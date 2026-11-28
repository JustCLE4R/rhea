# 03 — Plug-and-Play Tool Development Guide

This guide defines the **exact contract** for creating, isolating, testing, and auto-registering mini-tools so the platform scales seamlessly from 3 tools to 100+ tools.

---

## 1. Anatomy of a Single Tool

Every tool MUST live in its own directory under `frontend/src/tools/<slug>/`:

```text
frontend/src/tools/<slug>/
├── meta.ts         # REQUIRED: Lightweight metadata + React.lazy component loader
├── logic.ts        # REQUIRED: Pure TypeScript business logic (zero React imports)
├── logic.test.ts   # REQUIRED: Vitest unit tests for logic.ts (happy paths + edge cases)
├── index.tsx       # REQUIRED: Default-exported React UI component (lazy loaded)
└── index.test.tsx  # OPTIONAL: React Testing Library interaction tests
```

### Strict Rules Per File
- **`meta.ts` (CRITICAL):**
  - Exports `export const toolMeta: ToolDefinition = { ... }`.
  - Allowed imports: `lazy` from `'react'`, one icon from `'lucide-react'`, and `type { ToolDefinition }` from `'@/registry/types'`.
  - **FORBIDDEN** in `meta.ts`: importing `logic.ts`, heavy npm libraries, CSS files, or UI components directly. Only reference `./index` inside `lazy(() => import('./index'))`.
- **`logic.ts`:**
  - Pure, deterministic functions where possible (accept inputs + options, return typed result objects `{ output, error, ... }`).
  - Zero React imports so it can be tested at millisecond speed in Vitest or moved into a Web Worker later without rewriting.
- **`index.tsx`:**
  - Must `export default function <ToolName>Tool() { ... }`.
  - Wraps its UI in `<ToolPageShell meta={toolMeta}>`.
  - Keeps input/output state local (`useState`), so navigating away frees memory cleanly.
  - Heavy npm dependencies (e.g., `pdf-lib`, `exifr`, CodeMirror, syntax highlighters) MUST ONLY be imported inside this tool's `index.tsx` or `logic.ts`—never in shared layout files.

---

## 2. Canonical Registry Types (`frontend/src/registry/types.ts`)

```ts
import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';

export type ToolCategory =
  | 'developer'
  | 'productivity'
  | 'generators'
  | 'image'
  | 'pdf'
  | 'media'
  | 'network'
  | 'ai';

export type ExecutionMode = 'browser' | 'server-sync' | 'server-async';

export interface ToolDefinition {
  id: string;                 // Unique stable ID (usually identical to slug)
  slug: string;               // URL segment: /tools/<slug> (kebab-case)
  name: string;               // Display name, e.g. "JSON Formatter & Validator"
  shortDescription: string;   // 1-line card summary (max ~90 chars)
  description: string;        // Full description for ToolPageShell header
  category: ToolCategory;
  keywords: string[];         // Search synonyms for Cmd+K discovery
  icon: LucideIcon;
  executionMode: ExecutionMode;
  component: LazyExoticComponent<ComponentType>;
}

export interface CategoryMeta {
  id: ToolCategory;
  name: string;
  description: string;
  icon: LucideIcon;
}
```

---

## 3. Zero-Touch Auto-Registry (`frontend/src/registry/index.ts`)

Write this file ONCE. Never manually list individual tools here:

```ts
import type { ToolCategory, ToolDefinition } from './types';

interface ToolMetaModule {
  toolMeta: ToolDefinition;
}

const modules = import.meta.glob<ToolMetaModule>('../tools/*/meta.ts', {
  eager: true,
});

export const toolRegistry: ToolDefinition[] = Object.values(modules)
  .map((mod) => mod.toolMeta)
  .sort((a, b) => a.name.localeCompare(b.name));

export const toolMap = new Map<string, ToolDefinition>(
  toolRegistry.map((tool) => [tool.slug, tool]),
);

export function getToolBySlug(slug: string): ToolDefinition | undefined {
  return toolMap.get(slug);
}

export function getToolsByCategory(category: ToolCategory): ToolDefinition[] {
  return toolRegistry.filter((tool) => tool.category === category);
}

export function searchTools(query: string): ToolDefinition[] {
  const q = query.trim().toLowerCase();
  if (!q) return toolRegistry;
  return toolRegistry.filter((tool) => {
    const haystack = [
      tool.name,
      tool.shortDescription,
      tool.description,
      tool.category,
      ...tool.keywords,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}
```

### Mandatory Registry Integrity Test (`frontend/src/registry/index.test.ts`)
Always keep a Vitest suite asserting:
1. `toolRegistry.length > 0`
2. Every tool has a unique `id` and unique kebab-case `slug`
3. Every tool's `category` exists in `categories.ts`
4. Every tool has non-empty `name`, `shortDescription`, and at least 2 `keywords`

---

## 4. Tool Scaffolder CLI (`scripts/create-tool.mjs`)

Implement `scripts/create-tool.mjs` (repo root, generates into `frontend/src/tools/`) wired to the root `package.json` as `"create-tool": "node scripts/create-tool.mjs"`.

Usage:
```bash
pnpm create-tool jwt-decoder --name "JWT Decoder" --category developer
```

Behavior:
1. Validate slug is lowercase kebab-case (`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`) and folder does not already exist.
2. Validate category is one of the allowed `ToolCategory` values.
3. Generate `frontend/src/tools/<slug>/` with valid, lint-clean starter files:
   - `meta.ts`
   - `logic.ts`
   - `logic.test.ts`
   - `index.tsx`
4. Print next steps and the auto-registered URL `/tools/<slug>`.

---

## 5. Definition of Done for Any New Tool

Before marking any tool complete:
1. Folder exists at `frontend/src/tools/<slug>/` with `meta.ts`, `logic.ts`, `logic.test.ts`, `index.tsx`.
2. Zero files outside `frontend/src/tools/<slug>/` were edited to register the tool.
3. Zero imports from other folders under `frontend/src/tools/`.
4. Tool handles empty state, invalid input errors gracefully, mobile viewport, and dark mode cleanly.
5. `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` all pass, and `frontend/dist/assets/` contains a separate lazy JS chunk for the tool.
