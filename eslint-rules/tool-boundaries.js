// @ts-check
/**
 * Local ESLint rule enforcing tool isolation for `<srcDir>/tools/<category>/<slug>/**`.
 * `srcDir` (absolute path of the app's `src/`, i.e. what `@/` maps to) is a required option.
 *
 * - Relative imports must stay inside the tool's own folder (no `../other-tool` or `../../other-cat/other-tool`).
 * - `@/...` imports are limited to `@/components/*`, `@/lib/*`, and `@/registry/types` (plus npm/workspace packages such as `@utilix/shared`).
 * - `meta.ts` may only import `react`, `lucide-react`, and `@/registry/types`, and may only
 *   dynamically import `./index` (keeps the eagerly-loaded registry tiny).
 * - `logic.ts` must stay framework-agnostic: no React or UI imports.
 * - Code outside `src/tools/` must never import tool code (only the registry glob may).
 */
import path from 'node:path';

const ALLOWED_ALIAS = /^@\/(?:components|lib)(?:\/|$)|^@\/registry\/types$/;
const META_ALLOWED = new Set(['react', 'lucide-react', '@/registry/types']);
const LOGIC_FORBIDDEN = /^(?:react|react-dom)(?:\/|$)|^@\/components(?:\/|$)/;

/**
 * Posix separators and a lower-case drive letter, so `C:\x` (CLI) and `c:\x`
 * (editor integrations) compare equal on Windows.
 * @param {string} filename
 */
function normalizePath(filename) {
  return filename.split(path.sep).join('/').replace(/^[A-Z]:/, (drive) => drive.toLowerCase());
}

/**
 * @param {string} filename absolute normalized path
 * @param {string} srcDir absolute normalized path of the app's `src/`
 * @returns {{ webSrc: string, toolCategory: string | null, toolSlug: string | null, relativeInTool: string | null } | null}
 */
function locate(filename, srcDir) {
  if (!filename.startsWith(`${srcDir}/`)) return null;
  const webSrc = srcDir;
  const rest = filename.slice(srcDir.length + 1);
  const toolMatch = /^tools\/([^/]+)\/([^/]+)\/(.+)$/.exec(rest);
  return {
    webSrc,
    toolCategory: toolMatch ? (toolMatch[1] ?? null) : null,
    toolSlug: toolMatch ? (toolMatch[2] ?? null) : null,
    relativeInTool: toolMatch ? (toolMatch[3] ?? null) : null,
  };
}

/** @type {import('eslint').Rule.RuleModule} */
const toolBoundaries = {
  meta: {
    type: 'problem',
    docs: { description: 'Enforce isolation between mini-tools and the app shell.' },
    schema: [
      {
        type: 'object',
        properties: { srcDir: { type: 'string' } },
        required: ['srcDir'],
        additionalProperties: false,
      },
    ],
    messages: {
      crossTool:
        "Tool '{{from}}' must not import from tool '{{to}}'. Move shared code to src/components/tool-kit or src/lib.",
      escapeTool:
        "Relative imports must stay inside the tool folder. Use an '@/components/...' or '@/lib/...' alias for shared code.",
      forbiddenAlias:
        "Tools may only import '@/components/*', '@/lib/*', '@/registry/types', '@utilix/shared', or npm packages (got '{{source}}').",
      metaImport:
        "meta.ts must stay lightweight: only 'react', 'lucide-react', and '@/registry/types' are allowed (got '{{source}}').",
      metaDynamic: "meta.ts may only lazy-load './index' (got '{{source}}').",
      logicImport: "logic.ts must be pure TypeScript with no React/UI imports (got '{{source}}').",
      shellImportsTool:
        "App code must not import tool modules directly ('{{source}}'). Tools are discovered via the registry glob.",
    },
  },
  create(context) {
    const filename = normalizePath(context.filename);
    const srcDir = normalizePath(/** @type {{ srcDir: string }} */ (context.options[0]).srcDir);
    const location = locate(filename, srcDir);
    if (!location) return {};
    const { webSrc, toolCategory, toolSlug, relativeInTool } = location;
    const toolsDir = `${webSrc}/tools`;
    const fileDir = path.posix.dirname(filename);
    const isMeta = relativeInTool === 'meta.ts';
    const isLogic = relativeInTool === 'logic.ts';

    /**
     * @param {string} source
     * @returns {string | null} absolute posix path for relative/alias imports, else null
     */
    function resolveSource(source) {
      // join + normalize (not resolve) so Windows drive paths like `C:/...` stay intact.
      if (source.startsWith('.')) return path.posix.normalize(path.posix.join(fileDir, source));
      if (source.startsWith('@/')) return `${webSrc}/${source.slice(2)}`;
      return null;
    }

    /**
     * @param {import('estree').Node} node
     * @param {string} source
     * @param {boolean} isDynamic
     */
    function check(node, source, isDynamic) {
      const resolved = resolveSource(source);

      // App shell / shared code must never reach into a tool folder.
      if (!toolSlug) {
        if (resolved && (resolved === toolsDir || resolved.startsWith(`${toolsDir}/`))) {
          context.report({ node, messageId: 'shellImportsTool', data: { source } });
        }
        return;
      }

      if (isMeta) {
        if (isDynamic) {
          if (source !== './index') context.report({ node, messageId: 'metaDynamic', data: { source } });
        } else if (!META_ALLOWED.has(source)) {
          context.report({ node, messageId: 'metaImport', data: { source } });
        }
        return;
      }

      if (isLogic && LOGIC_FORBIDDEN.test(source)) {
        context.report({ node, messageId: 'logicImport', data: { source } });
        return;
      }

      const ownDir = `${toolsDir}/${toolCategory}/${toolSlug}`;
      if (resolved && resolved.startsWith(`${toolsDir}/`) && !resolved.startsWith(`${ownDir}/`) && resolved !== ownDir) {
        const segments = resolved.slice(toolsDir.length + 1).split('/');
        const to = segments[1] ?? segments[0] ?? '';
        context.report({ node, messageId: 'crossTool', data: { from: toolSlug, to } });
        return;
      }

      if (source.startsWith('.')) {
        if (!resolved || !(resolved === ownDir || resolved.startsWith(`${ownDir}/`))) {
          context.report({ node, messageId: 'escapeTool' });
        }
        return;
      }

      if (source.startsWith('@/') && !ALLOWED_ALIAS.test(source)) {
        context.report({ node, messageId: 'forbiddenAlias', data: { source } });
      }
    }

    /** @param {any} node */
    function checkStatic(node) {
      if (node.source && typeof node.source.value === 'string') check(node.source, node.source.value, false);
    }

    return {
      ImportDeclaration: checkStatic,
      ExportNamedDeclaration: checkStatic,
      ExportAllDeclaration: checkStatic,
      ImportExpression(node) {
        const { source } = node;
        if (source.type === 'Literal' && typeof source.value === 'string') {
          check(source, source.value, true);
        } else if (source.type === 'TemplateLiteral' && source.expressions.length === 0) {
          check(source, source.quasis[0]?.value.cooked ?? '', true);
        } else if (toolSlug) {
          context.report({ node: source, messageId: isMeta ? 'metaDynamic' : 'escapeTool', data: { source: '<expression>' } });
        }
      },
    };
  },
};

export default {
  meta: { name: 'local-tool-boundaries' },
  rules: { 'tool-boundaries': toolBoundaries },
};
