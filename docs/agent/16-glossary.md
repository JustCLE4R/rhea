# 16 — Glossary

Shared vocabulary used across the code and docs. Use these exact terms in code, commits and docs.

| Term | Meaning |
| --- | --- |
| **Tool** / **mini-tool** | One self-contained utility (e.g. JSON Formatter). Lives in `frontend/src/tools/<category>/<slug>/`. |
| **Slug** | Kebab-case tool identifier = folder name = URL segment (`/tools/<slug>`). Never renamed after release. |
| **Tool id** | `ToolDefinition.id`; equals the slug; what favorites and recents store. |
| **`meta.ts`** / **tool meta** | A tool's lightweight metadata (`toolMeta: ToolDefinition`), bundled eagerly into the dashboard. |
| **`logic.ts`** | A tool's pure, framework-free business logic (unit-tested, Worker-friendly). |
| **`index.tsx`** / **tool UI** | A tool's default-exported React component; becomes its own lazy chunk. |
| **`ToolDefinition`** | The metadata contract every tool exports (`registry/types.ts`). |
| **Registry** / **auto-registry** | `registry/index.ts`: discovers every `tools/*/*/meta.ts` via `import.meta.glob` and offers lookup/search helpers. |
| **Zero-touch registration** | Adding a tool requires creating only its folder; no other files change. |
| **Category** | Grouping of tools (`ToolCategory`): developer, productivity, generators, image, pdf, media, network, ai. Display data in `registry/categories.ts`. |
| **Execution mode** | Where a tool runs: `browser` (local), `server-sync` (Phase 4 API), `server-async` (Phase 5 job). Shown by `ExecutionModeBadge`. |
| **Tier** | The three execution tiers (browser / backend synchronous / background workers) in `01` §1. |
| **App shell** / **shell** | Everything around tools: `AppShell`, sidebar, top bar, command palette, dashboard, settings, pages. |
| **Tool host** | `ToolHostPage`: resolves the slug, records the visit, renders the tool inside an error boundary + Suspense. |
| **Tool-kit** | Shared building blocks for tools in `components/tool-kit/` (`ToolPageShell`, `CodeTextarea`, `CopyButton`, `SplitPane`, `FileDropzone`, …). |
| **Catalog components** | Cards, grids, chip rows and empty states that list tools (`components/catalog/`). |
| **UI primitives** | shadcn/ui components in `components/ui/` (generated, kept close to upstream). |
| **Command palette** | The ⌘K / Ctrl+K search dialog (`CommandSearch`, built on cmdk). |
| **Preferences** | The only persisted global state: favorites, recentTools, theme, sidebarCollapsed (`store/preferences.ts`). |
| **Recents** | Up to 8 most recently opened tool ids, most recent first. |
| **Zero-FOUC theme** | The inline script in `index.html` that applies the dark class before React renders. |
| **Archetype** | A standard tool layout pattern (text transform, generator, file processor, calculator, inspector), see `12` §1. |
| **Chunk** | A JS file emitted by the build. **Eager** chunks load with the page (entry + modulepreloads); **lazy** chunks load on demand (each tool). |
| **Vendor group** | A manual `codeSplitting` group in `vite.config.ts` (`vendor-react`, `vendor-router`). Eagerly preloaded. |
| **Boundary rule** | The custom ESLint rule `local/tool-boundaries` enforcing tool isolation. |
| **Workspace** / **monorepo** | The pnpm workspace with packages `@utilix/frontend`, `@utilix/shared` (later `@utilix/backend`). |
| **`@utilix/shared`** | Framework-agnostic Zod API contracts used by the frontend and the future backend. |
| **Gateway** | The `tools-gateway` nginx container: serves the SPA and (Phase 4) proxies `/api/*`. |
| **Tunnel** | Host `cloudflared` service routing `https://tools.yudistira.dev` to `127.0.0.1:2222`. |
| **Problem details** | RFC 9457 JSON error format (`problemDetailsSchema`) used by the API. |
| **Phase** | A roadmap stage (1 foundation ✅, 2 browser dev/productivity tools, 3 generators/media/light PDF, 4 backend, 5 workers, 6 AI). |
| **`pnpm check`** | The mandatory gate: typecheck + lint + test + build across the workspace. |
