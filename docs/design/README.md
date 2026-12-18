# Rhea: Design

**A self-hosted platform of small, independent utility tools at `tools.yudistira.dev`, built to grow to 100+ tools without becoming a tightly coupled monolith.**

Most tools run entirely in the browser, so the data never leaves the device. A few need the server (the Media Downloader, the URL Shortener), and they sit behind the same origin, under `/api/*`. Part of yudistira.dev.

---

## How to read this design

- **Start with this file**, then [`AGENTS.md`](../../AGENTS.md) for the current state, commands and the task router.
- **Every other file covers one area.** Read the ones a task needs; the table below says which.
- **Section numbers belong to their file.** Cite them with the file name: [`deployment.md`](deployment.md) §8, [`troubleshooting.md`](troubleshooting.md) #24b. Decisions are cited by number (D28) and live in [`docs/decisions.md`](../decisions.md).
- **What to build next** is in [`docs/plan.md`](../plan.md); **what's known but parked** is in [`docs/known-issues.md`](../known-issues.md).
- **When you change a file,** check its "Related" line for files that may need the same change, and [`recipes.md`](recipes.md) §12 for which doc records what.

## Files

| File | What's in it | Open it when working on |
| --- | --- | --- |
| [README.md](README.md) | Pitch, how to read, rules that apply everywhere, glossary | Always, first |
| [architecture.md](architecture.md) | Execution tiers, state layers, repo tree, dependency direction, runtime flow | Anything structural; where code belongs |
| [frontend.md](frontend.md) | Stack and versions, config files, app shell, routes, preferences and theme, design tokens, bundle rules, test setup | The app shell, pages, theme, Vite config |
| [tools.md](tools.md) | The tool contract, registry, ESLint boundaries, scaffolder, a tool's definition of done | Adding or changing any tool |
| [ui-ux-and-accessibility.md](ui-ux-and-accessibility.md) | Tool archetypes and skeletons, UX states, microcopy, accessibility and responsive checklists | A tool's `index.tsx`, any UI |
| [codebase-reference.md](codebase-reference.md) | Exact exports and props: registry, store, tool-kit, lib, router, shared | Looking up an API |
| [recipes.md](recipes.md) | Step-by-step how-tos: tool, shadcn primitive, category, schema, dependency, store, tool-kit, Web Worker, docs upkeep | Any routine change |
| [testing.md](testing.md) | What to test and how: logic, components, browser APIs, store, integration, lint boundaries | Every task |
| [security-and-privacy.md](security-and-privacy.md) | Privacy promise, browser threat model, CSP, supply chain, secrets | Untrusted input, files, HTML, crypto, randomness, new dependencies |
| [performance-and-dependencies.md](performance-and-dependencies.md) | Bundle baseline and budgets, measuring, runtime patterns, dependency and upgrade policy | A new library; anything that affects bundle size or speed |
| [backend-and-database.md](backend-and-database.md) | Fastify, Prisma 7, aaPanel MySQL `tools_db`, BullMQ, API and security rules, the monorepo integration checklist | `backend/`, `shared/` contracts, server tools |
| [media-downloader.md](media-downloader.md) | Media Downloader: architecture, REST API, errors, SSRF model, config, yt-dlp updates, limitations | The Media Downloader, the worker, the egress proxy |
| [deployment.md](deployment.md) | Topology, Dockerfiles, nginx, Compose (default, `--profile worker`, the dev stack), server procedures and checks | `deploy/`, Dockerfiles, CSP hash, Cloudflare |
| [troubleshooting.md](troubleshooting.md) | Known problems: symptom → cause → fix | A failing check or a strange error |
| [workflow.md](workflow.md) | Setup, the everyday loop, git conventions, CI, releases, the agent operating guide | Setup, commits, CI, maintenance |

Outside this folder: [`docs/plan.md`](../plan.md) (the batch plan), [`docs/plans/`](../plans/) (finished batches and batch designs), [`docs/decisions.md`](../decisions.md), [`docs/known-issues.md`](../known-issues.md), `docs/audits/` (audits and their reviews), [`docs/notes.md`](../notes.md) (the owner's scratchpad).

## Rules that apply everywhere

These hold in every file and every task. Their full wording is [`AGENTS.md`](../../AGENTS.md) §2 ("Golden rules"); if the two ever differ, `AGENTS.md` wins and this list gets fixed.

1. **Zero-touch tool registration:** a tool is one folder, `frontend/src/tools/<category>/<slug>/`, found by `import.meta.glob`; adding one never edits the router, sidebar, dashboard, search or registry ([tools.md](tools.md)).
2. **`meta.ts` stays tiny:** `lazy` from `react`, one `lucide-react` icon, `type { ToolDefinition }`, and `lazy(() => import('./index'))`. All metas load with the dashboard.
3. **No cross-tool imports,** and app code never imports tools. Shared code goes to `components/tool-kit/`, `lib/` or `@rhea/shared` (ESLint `local/tool-boundaries`).
4. **Pure logic** in `logic.ts`, covered by `logic.test.ts`, including empty and malformed input ([testing.md](testing.md)).
5. **Fault isolation:** every tool renders through `ToolHostPage` (`ToolErrorBoundary` + `Suspense`).
6. **State layering:** tool state is local; shareable options go in URL params; only shell preferences are persisted ([architecture.md](architecture.md) §2).
7. **Monorepo boundaries:** `frontend/` and `backend/` meet only through `@rhea/shared`, which stays framework-agnostic.
8. **Infra safety:** one origin (`/` and `/api/*`), only the gateway publishes a port (`0.0.0.0:2222`), never touch the host's `minecraft` database ([deployment.md](deployment.md)).
9. **Code and structured data use the lazy `CodeEditor`** with the matching `language` (including `ini`, D71); plain text uses `CodeTextarea`.
10. **Verify before claiming done:** `pnpm check` passes; never claim success with failing or skipped checks.

## Glossary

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
| **Tier** | The three execution tiers (browser / backend synchronous / background workers) in `architecture.md` §1. |
| **App shell** / **shell** | Everything around tools: `AppShell`, sidebar, top bar, command palette, dashboard, settings, pages. |
| **Tool host** | `ToolHostPage`: resolves the slug, records the visit, renders the tool inside an error boundary + Suspense. |
| **Tool-kit** | Shared building blocks for tools in `components/tool-kit/` (`ToolPageShell`, `CodeTextarea`, `CopyButton`, `SplitPane`, `FileDropzone`, …). |
| **Catalog components** | Cards, grids, chip rows and empty states that list tools (`components/catalog/`). |
| **UI primitives** | shadcn/ui components in `components/ui/` (generated, kept close to upstream). |
| **Command palette** | The ⌘K / Ctrl+K search dialog (`CommandSearch`, built on cmdk). |
| **Preferences** | The only persisted global state: favorites, recentTools, theme, sidebarCollapsed (`store/preferences.ts`). |
| **Recents** | Up to 8 most recently opened tool ids, most recent first. |
| **Zero-FOUC theme** | The inline script in `index.html` that applies the dark class before React renders. |
| **Archetype** | A standard tool layout pattern (text transform, generator, file processor, calculator, inspector), see `ui-ux-and-accessibility.md` §1. |
| **Chunk** | A JS file emitted by the build. **Eager** chunks load with the page (entry + modulepreloads); **lazy** chunks load on demand (each tool). |
| **Vendor group** | A manual `codeSplitting` group in `vite.config.ts` (`vendor-react`, `vendor-router`). Eagerly preloaded. |
| **Boundary rule** | The custom ESLint rule `local/tool-boundaries` enforcing tool isolation. |
| **Workspace** / **monorepo** | The pnpm workspace with packages `@rhea/frontend`, `@rhea/shared`, `@rhea/backend`. |
| **`@rhea/shared`** | Framework-agnostic Zod API contracts used by the frontend and the backend. |
| **Gateway** | The `tools-gateway` nginx container: serves the SPA and proxies `/api/*` (and `/s/*`) to the backend. |
| **Tunnel** | Host `cloudflared` service routing `https://tools.yudistira.dev` to `127.0.0.1:2222`. |
| **Problem details** | RFC 9457 JSON error format (`problemDetailsSchema`) used by the API, with a machine-readable `code`. |
| **Phase** | A roadmap stage (1 foundation, 2 browser dev/productivity tools, 3 generators/media/light PDF, 4 backend, 5 workers, 6 AI). See [`docs/plan.md`](../plan.md). |
| **Batch** | One numbered, reviewable unit of work in [`docs/plan.md`](../plan.md) (Files / Tasks / Verify). Finished batches move to [`docs/plans/done-batches.md`](../plans/done-batches.md). |
| **User path** | The route a real user takes to a feature: `/tools/<slug>` → `ToolHostPage` → lazy `index.tsx` → `logic.ts`; for server tools also `apiFetch` → nginx `/api/` → Fastify route → service → Prisma / BullMQ. A feature nobody can reach this way isn't done. |
| **D-entry** | A numbered decision in [`docs/decisions.md`](../decisions.md) (D1, D2, …). |
| **Builder's Call** | A small, reversible choice the building agent made itself; listed in its report, and recorded as a D-entry if it changes behaviour. |
| **Audit** | Claude Code's check of finished work, in `docs/audits/<date>-<topic>.md`; findings are MISS, INTENTIONAL, UNDER DEVELOPMENT or PRE-EXISTING. The other agent's answer is `<topic>.review.md`. |
| **Owner** | The person who owns the project, answers questions and says "next". |
| **`pnpm check`** | The mandatory gate: typecheck + lint + test + build across the workspace. |
