#!/usr/bin/env node
/**
 * Scaffold a new isolated mini-tool.
 *
 *   pnpm create-tool <slug> [--name "Tool Name"] [--category developer]
 *                           [--description "One-line summary"] [--mode browser]
 *
 * Missing --name / --category are prompted for in an interactive terminal; in
 * non-interactive shells the name is derived from the slug and the category
 * defaults to "developer". The tool is auto-registered: no other file changes.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS_DIR = path.join(ROOT, 'frontend/src/tools');
const TYPES_FILE = path.join(ROOT, 'frontend/src/registry/types.ts');
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXECUTION_MODES = ['browser', 'server-sync', 'server-async'];

const color = {
  red: (text) => `\x1b[31m${text}\x1b[0m`,
  green: (text) => `\x1b[32m${text}\x1b[0m`,
  cyan: (text) => `\x1b[36m${text}\x1b[0m`,
  dim: (text) => `\x1b[2m${text}\x1b[0m`,
};

function fail(message) {
  console.error(`${color.red('✖')} ${message}`);
  process.exit(1);
}

/** Reads the ToolCategory union from registry/types.ts so the list never drifts. */
function readCategories() {
  const source = readFileSync(TYPES_FILE, 'utf8');
  const block = /export type ToolCategory\s*=([^;]+);/.exec(source);
  if (!block) fail(`Could not find "export type ToolCategory" in ${path.relative(ROOT, TYPES_FILE)}`);
  const categories = [...block[1].matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1]);
  if (categories.length === 0) fail('ToolCategory union is empty.');
  return categories;
}

function toTitleCase(slug) {
  return slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function toPascalCase(slug) {
  const pascal = slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
  return /^[0-9]/.test(pascal) ? `Tool${pascal}` : pascal;
}

/** Escapes a value for use inside a single-quoted TS string literal. */
function quote(value) {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function printHelp(categories) {
  console.log(`
Usage: pnpm create-tool <slug> [options]

Options:
  --name <name>          Display name (default: derived from slug)
  --category <category>  One of: ${categories.join(', ')}
  --description <text>   One-line summary shown on cards
  --mode <mode>          Execution mode: ${EXECUTION_MODES.join(', ')} (default: browser)
  -h, --help             Show this help

Example:
  pnpm create-tool jwt-decoder --name "JWT Decoder" --category developer
`);
}

async function prompt(question, fallback) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} ${color.dim(`(${fallback})`)} `)).trim();
    return answer || fallback;
  } finally {
    rl.close();
  }
}

// ---------------------------------------------------------------------------
// Templates (kept lint-clean and type-safe; see frontend/src/tools/developer/json-formatter
// for the canonical, fully featured reference implementation).
// ---------------------------------------------------------------------------

function metaTemplate({ slug, name, description, category, mode }) {
  return `import { lazy } from 'react';
import { Wrench } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

// Keep this file lightweight: metadata + lazy loader only. Never import logic.ts,
// UI components, or heavy libraries here (enforced by ESLint).
export const toolMeta: ToolDefinition = {
  id: ${quote(slug)},
  slug: ${quote(slug)},
  name: ${quote(name)},
  shortDescription: ${quote(description)},
  description: ${quote(description)},
  category: ${quote(category)},
  keywords: [${slug
    .split('-')
    .concat(category)
    .map((keyword) => quote(keyword))
    .join(', ')}],
  icon: Wrench,
  executionMode: ${quote(mode)},
  component: lazy(() => import('./index')),
};
`;
}

function logicTemplate() {
  return `export interface TransformResult {
  output: string;
  error: string | null;
}

/**
 * Pure, framework-agnostic business logic. No React imports (enforced by ESLint),
 * so it can be unit tested in milliseconds or moved into a Web Worker later.
 */
export function transform(input: string): TransformResult {
  if (input.trim() === '') return { output: '', error: null };
  // TODO: implement the tool's real behaviour.
  return { output: input.trim(), error: null };
}
`;
}

function logicTestTemplate() {
  return `import { describe, expect, it } from 'vitest';
import { transform } from './logic';

describe('transform', () => {
  it('returns empty output for empty input', () => {
    expect(transform('')).toEqual({ output: '', error: null });
    expect(transform('   ')).toEqual({ output: '', error: null });
  });

  it('transforms input', () => {
    expect(transform('  hello  ')).toEqual({ output: 'hello', error: null });
  });
});
`;
}

function indexTemplate({ componentName }) {
  return `import { useMemo, useState } from 'react';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { transform } from './logic';
import { toolMeta } from './meta';

export default function ${componentName}Tool() {
  const [input, setInput] = useState('');
  const result = useMemo(() => transform(input), [input]);

  return (
    <ToolPageShell meta={toolMeta} onReset={() => setInput('')}>
      <SplitPane>
        <CodeTextarea
          label="Input"
          value={input}
          onChange={setInput}
          placeholder="Type or paste input…"
          error={result.error}
        />
        <CodeTextarea label="Output" value={result.output} placeholder="Output appears here" />
      </SplitPane>
    </ToolPageShell>
  );
}
`;
}

// ---------------------------------------------------------------------------

async function main() {
  const categories = readCategories();

  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        name: { type: 'string' },
        category: { type: 'string' },
        description: { type: 'string' },
        mode: { type: 'string', default: 'browser' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  const { values, positionals } = parsed;
  if (values.help) {
    printHelp(categories);
    return;
  }

  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

  let slug = positionals[0];
  if (!slug && interactive) slug = await prompt('Tool slug (kebab-case):', 'my-tool');
  if (!slug) {
    printHelp(categories);
    fail('Missing <slug>.');
  }
  if (!SLUG_PATTERN.test(slug)) {
    fail(`Invalid slug "${slug}". Use lowercase kebab-case, e.g. "jwt-decoder".`);
  }

  // Ensure slug is globally unique across all category folders (`frontend/src/tools/<category>/<slug>/`).
  if (existsSync(TOOLS_DIR)) {
    for (const entry of readdirSync(TOOLS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(TOOLS_DIR, entry.name, slug);
      if (existsSync(candidate)) {
        const existingRel = path.relative(ROOT, candidate).split(path.sep).join('/');
        fail(`A tool named "${slug}" already exists at ${existingRel}/.`);
      }
    }
  }

  let name = values.name?.trim();
  if (!name) name = interactive ? await prompt('Display name:', toTitleCase(slug)) : toTitleCase(slug);

  let category = values.category?.trim();
  if (!category) {
    category = interactive ? await prompt(`Category [${categories.join(', ')}]:`, 'developer') : 'developer';
  }
  if (!categories.includes(category)) {
    fail(`Invalid category "${category}". Choose one of: ${categories.join(', ')}.`);
  }

  const toolDir = path.join(TOOLS_DIR, category, slug);
  const relativeDir = path.relative(ROOT, toolDir).split(path.sep).join('/');
  if (existsSync(toolDir)) fail(`A tool named "${slug}" already exists at ${relativeDir}/.`);

  const mode = values.mode;
  if (!EXECUTION_MODES.includes(mode)) {
    fail(`Invalid mode "${mode}". Choose one of: ${EXECUTION_MODES.join(', ')}.`);
  }

  const description = values.description?.trim() || `${name} utility.`;
  const context = { slug, name, description, category, mode, componentName: toPascalCase(slug) };

  const files = {
    'meta.ts': metaTemplate(context),
    'logic.ts': logicTemplate(context),
    'logic.test.ts': logicTestTemplate(context),
    'index.tsx': indexTemplate(context),
  };

  mkdirSync(toolDir, { recursive: true });
  for (const [fileName, content] of Object.entries(files)) {
    writeFileSync(path.join(toolDir, fileName), content, { flag: 'wx' });
  }

  console.log(`
${color.green('✔')} Created ${color.cyan(name)} in ${relativeDir}/
${Object.keys(files)
  .map((fileName) => `   ${color.dim('•')} ${fileName}`)
  .join('\n')}

It is auto-registered — no router, sidebar, or search edits needed:
   ${color.cyan(`/tools/${slug}`)}

Next steps:
   1. Implement logic in ${relativeDir}/logic.ts and cover it in logic.test.ts
   2. Build the UI in ${relativeDir}/index.tsx and pick a fitting lucide icon in meta.ts
   3. Run from the repo root: pnpm check
`);
}

await main();
