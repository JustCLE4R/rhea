# AGENTS.md — Rhea, a personal utility platform (`tools.yudistira.dev`)

A self-hosted web platform of small, independent utility tools ("mini-tools"), designed to grow
to **100+ tools** without becoming a tightly coupled monolith. This file is the entry point for
any AI coding agent or human contributor. **Read this file and [`docs/design/README.md`](docs/design/README.md) before planning or editing.** Then open
the specific doc in `docs/design/` that the [task router](#5-task-router) points you to.
**Building, finishing, reporting or reviewing a batch? Follow [`.claude/skills/rhea-batch/SKILL.md`](.claude/skills/rhea-batch/SKILL.md)** (Claude Code loads it automatically; other agents read the same skill in `.agents/skills/`).
**What to build next** is in [`docs/plan.md`](docs/plan.md); settled decisions are in [`docs/decisions.md`](docs/decisions.md).

---

## 1. Current state (keep this section up to date)

| Area | Status |
| --- | --- |
| **Active phase** | **Phase 4/5 backend in progress** (Phases 1–3 Browser Tools complete except Batch 3.11, the Photo Collage extras: 92 browser tools + 2 server tools; Fastify 5 API + Media Downloader backend with BullMQ worker + URL Shortener with public `/s/:code` redirects, Prisma/MySQL). Batches 4.1–4.4 done; open batches and their order: [`docs/plan.md`](docs/plan.md) Status line. |
| Docs | Vanth layout since 2026-12-17 (D34): `docs/design/` (specs, index in its `README.md`), `docs/plan.md` + `docs/plans/`, `docs/decisions.md` (D1–D79), `docs/known-issues.md`, `docs/audits/` (first: `2026-12-17-batch-3.6.md`). |
| Frontend (`frontend/`) | Done: app shell, auto-registry, tool-kit (including lazy CodeMirror 6 `CodeEditor`), 94 tools (92 browser + the server-async `media/media-downloader` and the server-sync `network/url-shortener`; developer 24, productivity 17 (incl. `terbilang`: Indonesian/English number words, D70), generators & security 15, image 16 (incl. `text-to-image`: a mini editor with text layers, 10 themes, 8 bundled OFL fonts loaded only by this tool, export PNG/JPEG/WebP at 1–3× and clipboard copy, D47–D51; `photo-collage`: a blank canvas for up to 30 photos added by picker, drop or paste (phone photos upright, each shrunk once to 2560 px, the original never kept) to move, resize in proportion, trim, rotate, flip, snap to guides while moving and while resizing (D74/D75), align, crop to a shape, and give a border, rounded corners, a shadow and opacity; undo/redo; export PNG/JPEG/WebP at 1–3× and Copy PNG with no camera or location data; it shares the undo history, export planning, image checks and canvas-to-file code with `text-to-image` through `frontend/src/lib/` (`editor-history`, `editor-maths`, `image-export`, `image-input`, `image-canvas`); captions, layouts, filters and the saved draft are Batch 3.11, D72/D73; `ocr`: self-hosted tesseract.js served from `/ocr/<id>/`, English + Indonesian, Text and Code modes, images and PDFs; on an image the user can draw up to 10 numbered areas on the preview (mouse, touch or keyboard) and only those are read, each cut from the full-size picture and given its own block, D76–D79; `/ocr/` is the only path with `'wasm-unsafe-eval'`, D36–D40), PDF 11 (incl. `pdf-compressor`: Keep text re-encodes the images inside the PDF in place with `pdf-lib`, Pages as images rebuilds it from JPEG pages with pdf.js; D60–D64), network & sysadmin 9 (incl. `systemd-unit-builder`: .service/.timer/.socket/.path with hardening presets and a checked `OnCalendar`, paste a unit to edit it, D69), media 2 (`audio-trimmer`: waveform trim with fades, exports WAV and MP3 through the pure-JS `@breezystack/lamejs` loaded only for MP3, D67/D68); the `ai` category is registered with 0 tools); the JavaScript Playground and the API Request Builder run through the `/sandbox/*` pages (D28), `/api` dev proxy → `127.0.0.1:3000`. |
| Shared (`shared/`) | Zod API contracts (RFC 9457 problem details + `code`, health/hello, job schema, Media Downloader contracts), consumed by `frontend/` & `backend/`. |
| Backend (`backend/`) | Fastify 5 API (`/api/v1/health`, `/hello`, **`/media-downloader/*`**, **`/url-shortener/*`** + public **`/s/:code`** 302 redirects), RFC 9457 errors with `code`, Zod env, shared `@fastify/rate-limit`, Prisma 7 (`media_download_jobs`, `short_links` in `tools_db`), BullMQ producer; `dist/worker.js` runs yt-dlp/ffmpeg/Deno behind an SSRF egress proxy. Media Downloader is **off by default** (`MEDIA_DOWNLOADER_ENABLED`); frontend page at `/tools/media-downloader` (`docs/design/media-downloader.md`). URL Shortener is **off by default** (`URL_SHORTENER_ENABLED`; D33); `/s/:code` is a preview page (title, description, image, warnings; Continue at `/s/:code/go`, image at `/s/:code/image`; D52/D53), and `URL_SHORTENER_PREVIEW_FETCH=false` stops the outbound destination fetch. **Screenshots (Batch 4.9, D55–D59; `URL_SHORTENER_SCREENSHOTS_ENABLED`, off by default):** the preview page shows a screenshot of the destination (`/s/:code/screenshot`) taken by a background `link-screenshot` job (BullMQ, concurrency 1, results in Redis) that drives the isolated browser container; the page falls back to the destination's own image, then nothing, and is exactly the 4.8 page when the flag, Redis, the worker or the browser is off. |
| Deployment (`deploy/`) | `frontend/Dockerfile` (`tools-gateway`), `backend/Dockerfile` targets `runner` (API) / `worker` (Debian slim + yt-dlp + ffmpeg + Deno) / `migrate` / `browser` (Debian Chromium + the bundled agent, Batch 4.9), `deploy/nginx.conf` (`/api/` proxy, real client IP from `CF-Connecting-IP`, CSP), `deploy/docker-compose.yml` (`migrate` → `backend` + gateway; `--profile worker` adds `redis` + `worker` + `browser`: an isolated headless Chromium for short-link screenshots, on the internal-only `browser_net`, non-root, read-only, no secrets, every request through the worker's SSRF egress proxy; `deploy/check-browser-isolation.sh` proves it). Compose validated; **Docker images not built locally** (daemon off) — CI builds them; run `docs/design/deployment.md` §6/§8 checks on the server (Batch 4.5). |
| Starter tools | `json-formatter`, `base64-codec`, `password-generator` (+ 91 more across developer, productivity, generators/security, image, PDF, network and media) |
| Quality gate | `pnpm check` is flaky: on 2026-12-17 two `app.test.tsx` tests timed out under load in two full runs, then passed alone (Batch P.4); the full run on 2026-12-24 (frontend 2021 tests, backend 474 + 9 skipped) passed with no timeouts. Eager JS is **230.7 kB gzip, over the 220 kB budget** (Batch 3.12 added nothing, because the area editor lives inside the OCR tool's own lazy chunk; Batch 3.10.1 added nothing; Batch 3.10 added 0.3 kB for one meta; 230.4 kB after Batch 3.9, which added 1.0 kB for three metas; 229.4 kB after Batch 3.8, which added ~0.2 kB; 229.2 kB before it, after Batch 3.7; measured 2026-12-24 with `node .claude/skills/rhea-batch/scripts/eager-size.mjs`; 227.6 kB on 2026-12-02, 222.8 kB at commit 0551b27; each tool meta adds ~0.3 kB) — needs a follow-up (Batch P.1, `docs/design/performance-and-dependencies.md` §1). CodeMirror, `pdf-lib`, `pdfjs-dist`, dagre and imagetracerjs load on demand |
| CI / CD | `.github/workflows/ci.yml` (`pnpm check` + Compose validation + `frontend` & `backend` Docker image builds with a layer cache, `shellcheck` + `actionlint`; actions pinned to shas). `.github/workflows/deploy.yml` + `deploy/deploy.sh` + `deploy/runner-guard.sh` (D41, Batch P.5 **Group A done**): a green push to `main` deploys through a self-hosted runner with automatic rollback, **but nothing runs until the owner does Group B** (`docs/design/deployment.md` §10). |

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
   `html`, `yaml`, `toml`, `csv`, `typescript`, `javascript`, `markdown`, `env`, `css`, `ini`; also `java`, `csharp`, `prisma`, D30/D71) — never a
   raw monochrome `<textarea>` or `CodeTextarea` for code, markup, or config formats. Plain-text
   tools continue using `CodeTextarea`. Never import `@codemirror/*` eagerly in `meta.ts`,
   `AppShell`, `DashboardPage`, or `registry/`.
10. **Verify before claiming done.** `pnpm check` must pass (see §4). Never claim success with
    failing or skipped checks, and never disable or weaken a test to make checks pass.

The same rules, one line each, open [`docs/design/README.md`](docs/design/README.md) ("Rules that apply everywhere"); this section is the full wording and wins if they differ.

### Who does what (D34)

| Who | Does | Writes |
| --- | --- | --- |
| **Claude Code** | Plans, audits, decides with the owner, writes prompts and every doc edit | `docs/plan.md`, `docs/plans/*-design.md`, `docs/decisions.md`, `docs/known-issues.md`, `docs/design/*`, `docs/audits/<date>-<topic>.md`, `AGENTS.md` |
| **The building agent** (Antigravity, or Claude Code when the owner says so) | Builds batches, changes code and tests, confirms audits | Code, tests, `docs/audits/<date>-<topic>.review.md`; when building a batch, also its record (plan ticks + archive script, `AGENTS.md` §1, D-entries for its own Builder's Calls) |
| **The owner** | Answers numbered questions, accepts reviews, says "next" | Short answers ("1a 2b"), `docs/notes.md` |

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
│   ├── rules/rhea-memory.md        #   Owner preferences + environment gotchas (state lives in §1 here)
│   └── skills/                       #   Process: rhea-batch, rhea-plan, rhea-audit · Domain: rhea-tool-builder, rhea-backend-dev, rhea-deploy-ops
├── docs/
│   ├── design/                       # Binding specs + reference; start with design/README.md (index, rules, glossary)
│   ├── plan.md                       # The batch plan: status, open batches (Files / Tasks / Verify), Later
│   ├── plans/                        #   done-batches.md (archive) + <batch>-design.md for risky batches
│   ├── decisions.md                  # D-entries: settled decisions (don't re-decide)
│   ├── known-issues.md               # Parked problems the owner chose to fix later
│   ├── audits/                       # <date>-<topic>.md audits + .review.md answers (created by the first audit)
│   ├── notes.md                      # The owner's scratchpad (agents don't edit)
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
| **Building, finishing or reporting a batch** (the owner says "next", "lanjut", "build batch 4.6") | `docs/plan.md` (the batch), the `rhea-batch` skill, then the rows below for its area | What the batch's **Files** line lists |
| Adding, reordering, ticking or archiving a batch | The `rhea-plan` skill | `docs/plan.md`, `docs/plans/` |
| Auditing finished work, or writing a prompt for the other agent | The `rhea-audit` skill | `docs/audits/` (and the docs a decision changes) |
| **Adding a new tool** | `docs/design/tools.md`, `docs/design/recipes.md` §1, the `rhea-tool-builder` skill | Only `frontend/src/tools/<category>/<slug>/` |
| Changing an existing tool | `docs/design/tools.md` | Only that tool's folder |
| Building/changing a shared tool component | `docs/design/frontend.md` §4, `docs/design/codebase-reference.md` §3 | `frontend/src/components/tool-kit/` + tests |
| Changing the app shell (sidebar, search, dashboard, settings) | `docs/design/frontend.md` | `components/layout/`, `components/catalog/`, `pages/` |
| Adding a shadcn/ui primitive | `docs/design/recipes.md` §2, `docs/design/troubleshooting.md` | `frontend/src/components/ui/` |
| Adding a category | `docs/design/recipes.md` §3 | `registry/types.ts` + `registry/categories.ts` |
| Changing preferences / theme | `docs/design/frontend.md` §5, `docs/design/recipes.md` §5 | `store/preferences.ts` (+ `index.html` if the storage key/shape changes) |
| Adding an API contract schema | `docs/design/recipes.md` §4 | `shared/src/` |
| Adding a dependency | `docs/design/recipes.md` §6 | The right package's `package.json` via `pnpm --filter … add` |
| Lint/TS/test/build problem | `docs/design/troubleshooting.md` | Depends |
| Docker / Nginx / Cloudflare | `docs/design/deployment.md` | `deploy/`, `frontend/Dockerfile`, `.dockerignore` |
| Media Downloader backend (yt-dlp, jobs, SSRF proxy) | `docs/design/media-downloader.md`, `docs/design/deployment.md` §8 | `backend/src/modules/media-downloader/`, `backend/src/infra/`, `shared/src/media-downloader.ts` |
| Phase 4/5 backend work (API, DB, workers) | `docs/design/backend-and-database.md` (§5 integration checklist), the `rhea-backend-dev` skill | `backend/`, `shared/`, `deploy/`, workspace + ESLint config |
| Unsure why something is the way it is | `docs/decisions.md` | Nothing. Don't re-decide settled questions without the owner |
| Looking up an API (store, registry, tool-kit props) | `docs/design/codebase-reference.md` | n/a |
| Writing or fixing tests | `docs/design/testing.md` | `*.test.ts(x)` next to the code |
| Designing a tool's UI / UX / accessibility | `docs/design/ui-ux-and-accessibility.md` (archetype skeletons) | The tool's `index.tsx` |
| Handling untrusted input, files, HTML, crypto, randomness | `docs/design/security-and-privacy.md` | The tool's `logic.ts` / `index.tsx` |
| Adding a library, or anything affecting bundle size or speed | `docs/design/performance-and-dependencies.md` | `package.json` of the right package |
| Setup, commits, CI, releases, maintenance | `docs/design/workflow.md` | n/a |
| Unsure what a term means | `docs/design/README.md` | n/a |
| Planning what to build next | `docs/plan.md`, `docs/known-issues.md`, the `rhea-plan` skill | `docs/plan.md` (Claude Code) |

### Full doc index
The file table in [`docs/design/README.md`](docs/design/README.md#files) lists every design file, what it covers and when to open it. Outside `docs/design/`: `docs/plan.md`, `docs/plans/`, `docs/decisions.md`, `docs/known-issues.md`, `docs/audits/`, `docs/notes.md` (see §3).

---

## 6. Definition of done (every batch)

**Done means a user can reach it through the real path** (glossary: *user path*): `/tools/<slug>` → `ToolHostPage` → lazy `index.tsx` → `logic.ts`; for server tools also `apiFetch` → nginx `/api/` → Fastify route → service → Prisma / BullMQ. A tested function nothing calls is not a feature.

1. `pnpm check` passes from the repo root with zero errors and zero warnings.
2. New behaviour has tests: logic in `logic.test.ts`; shared components and store changes get tests too.
3. If you added a tool: `frontend/dist/assets/<slug>-*.js` exists (its own lazy chunk), and no file
   outside its folder changed.
4. UI works in light **and** dark mode and on a narrow (mobile) viewport; empty, working, error and
   success states handled (`docs/design/ui-ux-and-accessibility.md` §2); accessibility checklist passes (`docs/design/ui-ux-and-accessibility.md` §5).
5. Untrusted input is handled safely (`docs/design/security-and-privacy.md` §8); bundle budgets are respected (`docs/design/performance-and-dependencies.md` §2).
6. Docs updated if you changed a contract, command, structure, or decision: `AGENTS.md` §1 (state:
   what **runs**, not what exists), `docs/design/codebase-reference.md` (APIs), `docs/decisions.md` (new decisions),
   `docs/plan.md` (tick the batch, then run `node .claude/skills/rhea-plan/scripts/archive-done.mjs`).
7. Don't commit, push, or deploy unless the owner asked. When you do, use Conventional Commits (`docs/design/workflow.md` §3).
8. Report, then stop (the `rhea-batch` report template). Don't start the next batch until the owner says so.

---

## 7. Common agent mistakes (avoid these)

- ❌ Editing `router.tsx`, `SidebarNav.tsx`, `DashboardPage.tsx`, or `registry/index.ts` to add a tool.
- ❌ Importing `./logic` or a heavy library in `meta.ts`.
- ❌ Creating `tailwind.config.js` / `postcss.config.js` (Tailwind v4 is CSS-configured in `src/index.css`).
- ❌ Adding a broad `codeSplitting` group (e.g. all `node_modules` or all of `radix-ui`) in `vite.config.ts`:
  it drags tool-only code into the dashboard (`docs/design/troubleshooting.md`).
- ❌ Upgrading TypeScript to 7.x (typescript-eslint supports only `<6.1`) or using `baseUrl` (deprecated in TS 6).
- ❌ Running the shadcn CLI and keeping its `import { cn } from "cn"` output (`docs/design/troubleshooting.md`).
- ❌ Using `npm install`, adding a per-package lockfile, or adding ESLint/TypeScript to a package
  (they live at the root).
- ❌ Calling `setState` inside `useEffect` to derive data (React Compiler lint rule `set-state-in-effect`).
  Derive with `useMemo` or update in the event handler (see the password generator).
- ❌ Changing `PREFERENCES_STORAGE_KEY` or the persisted shape without updating the inline theme
  script in `frontend/index.html` and bumping the persist `version`.
- ❌ Publishing backend/worker/redis ports.
