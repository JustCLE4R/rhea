# AGENTS.md — Rhea, a personal utility platform (`tools.yudistira.dev`)

A self-hosted web platform of small, independent utility tools ("mini-tools"), designed to grow
to **100+ tools** without becoming a tightly coupled monolith. This file is the entry point for
any AI coding agent or human contributor. **Read it fully before planning or editing.** Then open
the specific doc in `docs/agent/` that the [task router](#5-task-router) points you to.

---

## 1. Current state (keep this section up to date)

| Area | Status |
| --- | --- |
| **Active phase** | **Phase 4/5 backend in progress** (Phases 1–3 Browser Tools complete: 85 browser tools + 2 server tools; Fastify 5 API + Media Downloader backend with BullMQ worker + URL Shortener with public `/s/:code` redirects, Prisma/MySQL). |
| Frontend (`frontend/`) | Done: app shell, auto-registry, tool-kit (including lazy CodeMirror 6 `CodeEditor`), 87 tools (85 browser + the server-async `media/media-downloader` and the server-sync `network/url-shortener`; developer 24, productivity 16, generators & security 15, image 13, PDF 10, network & sysadmin 8, media 1); the JavaScript Playground and the API Request Builder run through the `/sandbox/*` pages (`10` D28), `/api` dev proxy → `127.0.0.1:3000`. |
| Shared (`shared/`) | Zod API contracts (RFC 9457 problem details + `code`, health/hello, job schema, Media Downloader contracts), consumed by `frontend/` & `backend/`. |
| Backend (`backend/`) | Fastify 5 API (`/api/v1/health`, `/hello`, **`/media-downloader/*`**, **`/url-shortener/*`** + public **`/s/:code`** 302 redirects), RFC 9457 errors with `code`, Zod env, shared `@fastify/rate-limit`, Prisma 7 (`media_download_jobs`, `short_links` in `tools_db`), BullMQ producer; `dist/worker.js` runs yt-dlp/ffmpeg/Deno behind an SSRF egress proxy. Media Downloader is **off by default** (`MEDIA_DOWNLOADER_ENABLED`); frontend page at `/tools/media-downloader` (`17`). URL Shortener is **off by default** (`URL_SHORTENER_ENABLED`; `10` D33). |
| Deployment (`deploy/`) | `frontend/Dockerfile` (`tools-gateway`), `backend/Dockerfile` targets `runner` (API) / `worker` (Debian slim + yt-dlp + ffmpeg + Deno) / `migrate`, `deploy/nginx.conf` (`/api/` proxy, real client IP from `CF-Connecting-IP`, CSP), `deploy/docker-compose.yml` (`migrate` → `backend` + gateway; `--profile worker` adds `redis` + `worker`). Compose validated; **Docker images not built locally** (daemon off) — CI builds them; run `05` §6/§8 checks on the server. |
| Starter tools | `json-formatter`, `base64-codec`, `password-generator` (+ 84 more across developer, productivity, generators/security, image, PDF, network and media) |
| Quality gate | `pnpm check` green. Eager JS is **227.6 kB gzip, over the 220 kB budget** (already 222.8 kB at commit 0551b27; each tool meta adds ~0.3 kB) — needs a follow-up (`14` §1). CodeMirror, `pdf-lib`, `pdfjs-dist`, dagre and imagetracerjs load on demand |
| CI | `.github/workflows/ci.yml` (`pnpm check` + Compose validation + `frontend` & `backend` Docker image builds) |

**Out of scope until explicitly requested:** authentication/accounts, GraphQL/tRPC, `@tanstack/react-query`, SSR/Next.js.

---

## 2. Golden rules (non-negotiable)

1. **Zero-touch tool registration.** A tool is one folder, `frontend/src/tools/<category>/<slug>/`, and is
   auto-discovered by `import.meta.glob` in `frontend/src/registry/index.ts`. Adding a tool must
   never require editing the router, sidebar, dashboard, search, or registry.
2. **`meta.ts` stays tiny.** It may import only `lazy` from `react`, one icon from `lucide-react`,
   and `type { ToolDefinition }` from `@/registry/types`, and may only `lazy(() => import('./index'))`.
   All metas are bundled eagerly into the dashboard, so anything heavy here bloats every page.
3. **No cross-tool imports.** `tools/a/**` never imports `tools/b/**`. App code (pages, layout,
   lib, …) never imports tool modules. Shared code goes to `frontend/src/components/tool-kit/`,
   `frontend/src/lib/`, or the `shared/` package. Enforced by ESLint (`local/tool-boundaries`).
4. **Pure logic.** Business logic lives in `logic.ts` (no React, no DOM UI) with Vitest coverage
   in `logic.test.ts`, including empty and malformed input.
5. **Fault isolation.** Every tool renders inside `<ToolErrorBoundary>` + `<Suspense>` (done for you
   by `ToolHostPage`). Never bypass `ToolHostPage` to render a tool.
6. **State layering.** Tool state is local `useState`. Shareable options go in URL search params.
   Only shell preferences (`favorites`, `recentTools`, `theme`, `sidebarCollapsed`) go in the
   persisted Zustand store. Never add tool data to the global store.
7. **Monorepo boundaries.** `frontend/` and `backend/` never import each other. Cross-project code
   goes through `@rhea/shared`, which must stay framework-agnostic (no React, no Node-only APIs).
8. **Infra safety.** Frontend and API share one origin (`/` and `/api/*`), never a sub-subdomain.
   Only the Nginx gateway publishes a host port (`0.0.0.0:2222`). Never touch the
   host's `minecraft` MySQL database.
9. **Syntax-highlighted code editors.** Structured-data and code tools MUST use the lazy-loaded
   `@/components/tool-kit/CodeEditor` with the matching `language` prop (`json`, `sql`, `xml`,
   `html`, `yaml`, `toml`, `csv`, `typescript`, `javascript`, `markdown`, `env`, `css`) — never a
   raw monochrome `<textarea>` or `CodeTextarea` for code, markup, or config formats. Plain-text
   tools continue using `CodeTextarea`. Never import `@codemirror/*` eagerly in `meta.ts`,
   `AppShell`, `DashboardPage`, or `registry/`.
10. **Verify before claiming done.** `pnpm check` must pass (see §4). Never claim success with
    failing or skipped checks.

---

## 3. Repository map

```text
.
├── AGENTS.md                         # ← you are here (universal agent entry point)
├── CLAUDE.md                         # Claude Code shim → AGENTS.md
├── .cursor/rules/project.mdc         # Cursor always-apply rule → AGENTS.md & .agents/
├── .gemini/settings.json             # Gemini CLI context → AGENTS.md
├── .claude/skills/                   # Claude Code mirror of .agents/skills/ (keep both in sync)
├── .agents/                          # Portable AI memory & skills (Antigravity / Codex / Cursor / CLI)
│   ├── HANDOFF.md                    #   Ready-to-paste session handoff prompt + timeline digest
│   ├── rules/rhea-memory.md        #   Persistent workspace memory (preferences, state, gotchas)
│   └── skills/                       #   rhea-tool-builder, rhea-backend-dev, rhea-deploy-ops
├── docs/
│   ├── agent/                        # Binding specs + reference (see task router)
│   ├── prompts/                      # Copy-paste prompts (add tool, start phases)
│   └── assets/                       # README hero/divider SVGs (animated, GitHub-safe; docker-ignored)
│
├── package.json                      # Root scripts (pnpm -r) + repo-wide devDeps: TypeScript, ESLint
├── pnpm-workspace.yaml               # Packages: frontend, shared, backend
├── pnpm-lock.yaml                    # Single lockfile for the whole workspace
├── tsconfig.base.json                # Strict TS options, extended by every package
├── eslint.config.js                  # ONE flat config for the repo, with per-package sections
├── eslint-rules/tool-boundaries.js   # Custom rule: tool isolation / meta.ts / logic.ts purity
├── scripts/create-tool.mjs           # `pnpm create-tool <slug> --category <cat>` scaffolder
├── scripts/readme-catalog.mjs        # `pnpm readme:catalog`: README tool catalog from every meta.ts
├── .vscode/                          # Editor: workspace TypeScript SDK, ESLint flat config
├── .github/workflows/ci.yml          # GitHub Actions CI (`pnpm check` + Compose & Docker image builds)
├── .dockerignore                     # Docker build context = repo root
│
├── shared/                           # @rhea/shared: Zod API contracts (TS source, no build)
├── frontend/                         # @rhea/frontend: Vite + React 19 SPA
│   ├── src/app/                      #   router.tsx (routes), providers.tsx (theme, toaster)
│   ├── src/components/ui/            #   shadcn/ui primitives (generated; keep close to upstream)
│   ├── src/components/layout/        #   AppShell, Sidebar, TopBar, CommandSearch, Settings…
│   ├── src/components/tool-kit/      #   Building blocks every tool uses (ToolPageShell, …)
│   ├── src/components/catalog/       #   Tool cards/grid, chip rows, empty states
│   ├── src/pages/                    #   Dashboard, Category, ToolHost, NotFound
│   ├── src/registry/                 #   types, categories, auto-registry (+ integrity test)
│   ├── src/store/preferences.ts      #   The ONLY global store (persisted preferences)
│   ├── src/lib/                      #   cn, format, download, theme, platform, site, api-client
│   ├── src/tools/<category>/<slug>/  #   Grouped by category; one folder per tool (meta, logic, logic.test, index)
│   └── Dockerfile                    #   Static build → nginx image (context: repo root)
├── backend/                          # @rhea/backend: Fastify 5 API + BullMQ worker, Prisma schema, Dockerfile targets runner/worker/migrate
└── deploy/                           # docker-compose.yml + nginx.conf (SPA + /api/ gateway, CSP, worker profile)
```

---

## 4. Commands (always run from the repo root)

Toolchain: **Node ≥ 22**, **pnpm 12** (pinned via `packageManager`; use `corepack enable` or
`npm i -g pnpm`). Never use npm or yarn to install packages, because that breaks the workspace lockfile.

| Command | What it does |
| --- | --- |
| `pnpm install` | Install every workspace package |
| `pnpm dev` | Run every package's `dev` (frontend → http://localhost:5173) |
| `pnpm typecheck` | `tsc` in every package (`frontend`: `tsc -b`, `shared`: `tsc --noEmit`) |
| `pnpm lint` | `eslint . --max-warnings 0` over the whole repo (includes tool-isolation rules) |
| `pnpm lint:fix` | ESLint autofix |
| `pnpm test` | Vitest in every package that has tests |
| `pnpm build` | Build every package (frontend → `frontend/dist/`) |
| **`pnpm check`** | **typecheck + lint + test + build. Must pass before finishing ANY task.** |
| `pnpm create-tool <slug> --name "…" --category <cat>` | Scaffold a new tool |
| `pnpm readme:catalog` | Regenerate the README tool catalog + counts from every `meta.ts` (run after adding/removing a tool) |
| `pnpm --filter @rhea/frontend <script>` | Run one package's script (e.g. `preview`, `test:watch`) |
| `pnpm --filter @rhea/frontend exec vitest run <path>` | Run a subset of frontend tests |

---

## 5. Task router

Find your task, read the doc, then touch only the listed places.

| If you are… | Read first | You will touch |
| --- | --- | --- |
| **Adding a new tool** | `03-tool-development.md`, `08-recipes.md` §1, `docs/prompts/ADD-NEW-TOOL.md` | Only `frontend/src/tools/<category>/<slug>/` |
| Changing an existing tool | `03-tool-development.md` | Only that tool's folder |
| Building/changing a shared tool component | `02-frontend-guide.md` §4, `07-codebase-reference.md` §3 | `frontend/src/components/tool-kit/` + tests |
| Changing the app shell (sidebar, search, dashboard, settings) | `02-frontend-guide.md` | `components/layout/`, `components/catalog/`, `pages/` |
| Adding a shadcn/ui primitive | `08-recipes.md` §2, `09-troubleshooting.md` | `frontend/src/components/ui/` |
| Adding a category | `08-recipes.md` §3 | `registry/types.ts` + `registry/categories.ts` |
| Changing preferences / theme | `02-frontend-guide.md` §5, `08-recipes.md` §5 | `store/preferences.ts` (+ `index.html` if the storage key/shape changes) |
| Adding an API contract schema | `08-recipes.md` §4 | `shared/src/` |
| Adding a dependency | `08-recipes.md` §6 | The right package's `package.json` via `pnpm --filter … add` |
| Lint/TS/test/build problem | `09-troubleshooting.md` | Depends |
| Docker / Nginx / Cloudflare | `05-deployment-and-infra.md` | `deploy/`, `frontend/Dockerfile`, `.dockerignore` |
| Media Downloader backend (yt-dlp, jobs, SSRF proxy) | `17-media-downloader.md`, `05` §8 | `backend/src/modules/media-downloader/`, `backend/src/infra/`, `shared/src/media-downloader.ts` |
| Starting Phase 4/5 (backend, DB, workers) | `04-backend-and-database.md`, `docs/prompts/START-PHASE-4.md` | `backend/`, `shared/`, `deploy/`, workspace + ESLint config |
| Unsure why something is the way it is | `10-decisions.md` | Nothing. Don't re-decide settled questions without the user |
| Looking up an API (store, registry, tool-kit props) | `07-codebase-reference.md` | n/a |
| Writing or fixing tests | `11-testing-guide.md` | `*.test.ts(x)` next to the code |
| Designing a tool's UI / UX / accessibility | `12-ui-ux-and-accessibility.md` (archetype skeletons) | The tool's `index.tsx` |
| Handling untrusted input, files, HTML, crypto, randomness | `13-security-and-privacy.md` | The tool's `logic.ts` / `index.tsx` |
| Adding a library, or anything affecting bundle size or speed | `14-performance-and-dependencies.md` | `package.json` of the right package |
| Setup, commits, CI, releases, maintenance | `15-workflow-and-maintenance.md` | n/a |
| Unsure what a term means | `16-glossary.md` | n/a |
| Planning what to build next | `06-roadmap-and-tasks.md` | n/a |

### Full doc index (`docs/agent/`)
| Doc | Covers |
| --- | --- |
| `01-architecture` | Execution tiers, state layers, repo tree, dependency direction, runtime flow |
| `02-frontend-guide` | Stack/versions, config files, app shell, routes, preferences/theme, design tokens, bundle rules, test setup |
| `03-tool-development` | Tool contract, registry, ESLint boundaries, scaffolder, tool definition of done |
| `04-backend-and-database` | Phase 4–5 spec (Fastify, Prisma, MySQL, BullMQ) + monorepo integration checklist |
| `05-deployment-and-infra` | Topology, Dockerfile, nginx, compose, server procedures, verification |
| `06-roadmap-and-tasks` | Status, acceptance checklist, follow-ups, backlog with slugs |
| `07-codebase-reference` | Exact exports and props (registry, store, tool-kit, lib, router, shared) |
| `08-recipes` | Step-by-step how-tos (tool, shadcn, category, schema, deps, store, …) |
| `09-troubleshooting` | Known problems, symptom → cause → fix |
| `10-decisions` | Settled decisions and reasons (don't re-decide) |
| `11-testing-guide` | What to test and how (logic, components, browser APIs, store, integration) |
| `12-ui-ux-and-accessibility` | Tool archetypes + skeletons, states, microcopy, a11y and responsive checklists |
| `13-security-and-privacy` | Privacy promise, browser threat model, CSP plan, supply chain, secrets |
| `14-performance-and-dependencies` | Bundle baseline and budgets, measuring, runtime patterns, dependency and upgrade policy |
| `15-workflow-and-maintenance` | Setup, everyday loop, git conventions, CI proposal, releases, agent operating guide |
| `16-glossary` | Shared vocabulary |
| `17-media-downloader` | Media Downloader backend: architecture, REST API, errors, security model, config, yt-dlp updates, limitations |

---

## 6. Definition of done (every task)

1. `pnpm check` passes from the repo root with zero errors and zero warnings.
2. New behaviour has tests: logic in `logic.test.ts`; shared components and store changes get tests too.
3. If you added a tool: `frontend/dist/assets/<slug>-*.js` exists (its own lazy chunk), and no file
   outside its folder changed.
4. UI works in light **and** dark mode and on a narrow (mobile) viewport; empty, working, error and
   success states handled (`12` §2); accessibility checklist passes (`12` §5).
5. Untrusted input is handled safely (`13` §8); bundle budgets are respected (`14` §2).
6. Docs updated if you changed a contract, command, structure, or decision: `AGENTS.md` §1 (state),
   `07-codebase-reference.md` (APIs), `10-decisions.md` (new decisions), `06` (roadmap checkboxes).
7. Don't commit, push, or deploy unless the user asked. When you do, use Conventional Commits (`15` §3).

---

## 7. Common agent mistakes (avoid these)

- ❌ Editing `router.tsx`, `SidebarNav.tsx`, `DashboardPage.tsx`, or `registry/index.ts` to add a tool.
- ❌ Importing `./logic` or a heavy library in `meta.ts`.
- ❌ Creating `tailwind.config.js` / `postcss.config.js` (Tailwind v4 is CSS-configured in `src/index.css`).
- ❌ Adding a broad `codeSplitting` group (e.g. all `node_modules` or all of `radix-ui`) in `vite.config.ts`:
  it drags tool-only code into the dashboard (`09-troubleshooting.md`).
- ❌ Upgrading TypeScript to 7.x (typescript-eslint supports only `<6.1`) or using `baseUrl` (deprecated in TS 6).
- ❌ Running the shadcn CLI and keeping its `import { cn } from "cn"` output (`09-troubleshooting.md`).
- ❌ Using `npm install`, adding a per-package lockfile, or adding ESLint/TypeScript to a package
  (they live at the root).
- ❌ Calling `setState` inside `useEffect` to derive data (React Compiler lint rule `set-state-in-effect`).
  Derive with `useMemo` or update in the event handler (see the password generator).
- ❌ Changing `PREFERENCES_STORAGE_KEY` or the persisted shape without updating the inline theme
  script in `frontend/index.html` and bumping the persist `version`.
- ❌ Publishing backend/worker/redis ports.
