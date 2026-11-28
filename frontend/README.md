# @utilix/frontend

Vite + React 19 SPA in the Utilix pnpm monorepo. Every Phase 1 tool runs entirely in the browser.

**Stack:** TypeScript (strict) · React 19 + Vite 8 · Tailwind CSS v4 · shadcn/ui (Radix) ·
TanStack Router · Zustand (preferences only) · Zod · Vitest + Testing Library

## Commands

Day-to-day commands run from the **repo root** (`pnpm dev`, `pnpm check`, `pnpm create-tool`; see the
root README). The scripts this package contributes:

| Script | What it does |
| --- | --- |
| `dev` | Vite dev server at http://localhost:5173 |
| `build` | Production build to `frontend/dist/` |
| `preview` | Serve the production build (`pnpm --filter @utilix/frontend preview`) |
| `typecheck` | `tsc -b` |
| `test` / `test:watch` | Vitest unit, component, and integration tests |

Linting uses the root `eslint.config.js` (`pnpm lint` at the root).

## Adding a tool

```bash
pnpm create-tool jwt-decoder --name "JWT Decoder" --category developer   # from the repo root
```

This creates `frontend/src/tools/jwt-decoder/` and **nothing else needs editing**. The tool is
auto-discovered by `import.meta.glob` in `src/registry/index.ts` and appears at `/tools/jwt-decoder`,
on the dashboard, in the sidebar category counts, in `Ctrl/⌘+K` search, and in favorites and recents.

| File | Purpose |
| --- | --- |
| `meta.ts` | Lightweight metadata + `lazy(() => import('./index'))`. Bundled eagerly, so keep it tiny. |
| `logic.ts` | Pure TypeScript business logic. No React. |
| `logic.test.ts` | Vitest tests for `logic.ts`. |
| `index.tsx` | Default-exported UI, composed from `@/components/tool-kit`. Loaded on demand. |

ESLint enforces the boundaries: a tool may import only its own files, `@/components/*`, `@/lib/*`,
`@/registry/types`, `@utilix/shared`, and npm packages. `meta.ts` may import only `react`, `lucide-react`,
and types. `logic.ts` may not import React. App code may never import tool modules. See
[`../eslint-rules/tool-boundaries.js`](../eslint-rules/tool-boundaries.js) and the full contract in
[`../docs/agent/03-tool-development.md`](../docs/agent/03-tool-development.md).

Every tool builds into its own chunk (`dist/assets/<slug>-*.js`), so the dashboard never downloads
tool code. Each tool renders inside `ToolErrorBoundary` + `Suspense`, so a crash stays contained to that tool.

## Layout

```text
src/
  app/            router (code-based TanStack Router) + providers
  components/
    ui/           shadcn/ui primitives
    layout/       AppShell, Sidebar, TopBar, CommandSearch, ThemeToggle, SettingsDialog
    tool-kit/     ToolPageShell, ToolErrorBoundary, ToolSkeleton, CopyButton, SplitPane, CodeTextarea, FileDropzone
    catalog/      Tool cards, chip rows, empty states
  pages/          Dashboard, Category, ToolHost, NotFound
  registry/       types, categories, import.meta.glob auto-registry (+ integrity test)
  store/          Zustand persisted preferences (favorites, recents, theme, sidebar)
  lib/            utils, formatting, download, theme, Phase 4 api-client placeholder
  tools/<slug>/   one folder per tool
Dockerfile        static build → nginx image (build context: repo root)
```
