# System Architecture & State Design

> **Related:** [frontend.md](frontend.md) · [backend-and-database.md](backend-and-database.md) · [tools.md](tools.md). Index: [README.md](README.md).

## 1. Architectural vision

`tools.yudistira.dev` is a personal, self-hosted utility platform. It starts as a **client-first
static SPA** and grows into a **modular-monolith backend + isolated heavy-worker tier** without a
rewrite. Each tool declares where it runs through `executionMode`.

### Three execution tiers

| Tier | `executionMode` | Where it runs | Introduced | Examples |
| :--- | :--- | :--- | :--- | :--- |
| **1. Browser-only** | `'browser'` | User's browser (main thread, Web Workers, Canvas, Web Crypto, light WASM) | Phase 1–3 | Formatters, encoders, generators, calculators, client-side image resize/EXIF, small `pdf-lib` merges (<25 MB). Inputs never leave the device. |
| **2. Backend synchronous** | `'server-sync'` | Fastify 5 API container (`backend/`) | Phase 4 (live) | **Now:** URL Shortener (D33). **Planned:** `sharp` batch images, `qpdf`, HTTP header/DNS/SSL inspectors (<3–5 s; Batch 4.7). |
| **3. Background workers** | `'server-async'` | BullMQ worker container + `redis:7-alpine` (`--profile worker`) | Phase 4 (live) → Phase 5 | **Now:** Media Downloader (`yt-dlp` + ffmpeg, D22). **Later:** Ghostscript compression, Poppler, Tesseract OCR, FFmpeg conversion (>5 s, up to 15+ min). |

### Why a static SPA (Vite + React 19), not Next.js/SSR
- Tools work on ephemeral input in the browser (`FileReader`, Canvas, Web Crypto, Web Workers).
- SSR adds hydration complexity and Node RAM on a home server with no benefit for a personal tool.
- Nginx serves static assets behind Cloudflare: sub-50 ms loads, ~10–20 MB RAM.

---

## 2. State management layers

Never put all state in one global store. Use exactly these four layers:

| # | Layer | Mechanism | What belongs there | Lifetime |
| - | --- | --- | --- | --- |
| 1 | **Tool-local state** | `useState` / `useReducer` / `useMemo` inside the tool | Inputs, outputs, errors, toggles, previews | Unmounted (garbage-collected) when you leave the tool |
| 2 | **Shareable options** | URL search params (TanStack Router) | Bookmarkable config (e.g. dashboard `?q=` / `?category=`; future tool options like `?indent=4`) | URL |
| 3 | **Persistent preferences** | `zustand` + `persist` → `localStorage` (`frontend/src/store/preferences.ts`) | ONLY `favorites`, `recentTools` (max 8), `theme`, `sidebarCollapsed` | Across sessions; export/import via Settings |
| 4 | **Server/job state** | Tool-local state + `apiFetch` (each server tool has its own `api.ts`) | Requests, job polling, downloads, owner tokens (in memory only) | While the tool is open. `@tanstack/react-query` is **not installed**: out of scope until the owner asks (`AGENTS.md` §1) |

> **On-device drafts (D72):** a tool that a D-entry allows (so far Local Scratchpad and Photo Collage) may save its own draft in `localStorage` or IndexedDB under a tool-owned key. It is still tool state (layer 1), never the global store; the rules are in `security-and-privacy.md` §3.

---

## 3. Repository structure (as built)

Standard **pnpm workspace monorepo**. Repo-wide tooling lives at the root. Packages hold only their
own build/dev/test setup.

```text
.
├── package.json                      # Root scripts (pnpm -r …) + devDeps: typescript, eslint, plugins
├── pnpm-workspace.yaml               # packages: frontend, shared, backend; allowBuilds (esbuild, prisma, msgpackr-extract off)
├── pnpm-lock.yaml
├── tsconfig.base.json                # Strict compiler options (strict, noUncheckedIndexedAccess, …)
├── eslint.config.js                  # Root flat config: repo-wide → sandbox pages → shared/ → backend/ → frontend/ sections
├── eslint-rules/tool-boundaries.js   # Custom rule, configured with { srcDir: frontend/src }
├── scripts/create-tool.mjs           # Scaffolder (writes into frontend/src/tools/<category>/<slug>/)
├── scripts/readme-catalog.mjs        # `pnpm readme:catalog`: README tool catalog + counts from every meta.ts
├── .vscode/settings.json             # typescript.tsdk → workspace TS; ESLint flat config
├── .dockerignore                     # Context = repo root; excludes docs/, deploy/, agent folders, node_modules, dist, .env*
│
├── shared/                           # @rhea/shared (ships TS source; consumers compile it)
│   ├── package.json                  # exports "./src/index.ts"; dep: zod
│   ├── tsconfig.json                 # extends ../tsconfig.base.json
│   └── src/
│       ├── index.ts                  # re-exports every module below
│       ├── api.ts                    # API_BASE_PATH ('/api/v1'), problemDetailsSchema (RFC 9457 + code)
│       ├── jobs.ts                   # jobStatusSchema, jobSchema, enqueueJobResponseSchema
│       ├── media-downloader.ts       # Media Downloader request/response contracts
│       └── url-shortener.ts          # URL Shortener request/response contracts
│
├── frontend/                         # @rhea/frontend
│   ├── index.html                    # Inline pre-mount theme script (zero-FOUC)
│   ├── package.json                  # Scripts: dev, build, preview, typecheck (tsc -b), test, test:watch
│   ├── vite.config.ts                # react + tailwind plugins, @ alias, vendor groups, Vitest config
│   ├── components.json               # shadcn/ui config (new-york, zinc, lucide)
│   ├── tsconfig.json                 # Solution file → tsconfig.app.json + tsconfig.node.json
│   ├── tsconfig.app.json             # src/ (DOM libs, vite/client types, @/* paths)
│   ├── tsconfig.node.json            # vite.config.ts (node types)
│   ├── Dockerfile                    # Multi-stage: pnpm build → nginx:stable-alpine
│   ├── public/                       # favicon.svg (+ icon-*.svg variants and favicon.svgBAK, kept on purpose)
│   │   └── sandbox/                  # js-runner + http-client pages (own CSP, sandbox="allow-scripts", D28)
│   └── src/
│       ├── main.tsx                  # createRoot → <Providers><RouterProvider/></Providers>
│       ├── index.css                 # Tailwind v4 + tw-animate-css + theme tokens (:root / .dark)
│       ├── app/
│       │   ├── router.tsx            # Code-based route tree + createAppRouter() factory
│       │   ├── providers.tsx         # TooltipProvider, ThemeSync, sonner Toaster
│       │   └── app.test.tsx          # Integration tests (routing, lazy tools, favorites, 404s)
│       ├── components/
│       │   ├── ui/                   # shadcn/ui primitives (generated)
│       │   ├── layout/               # AppShell, Sidebar, SidebarNav, TopBar, Brand, CommandSearch,
│       │   │                         #   ThemeToggle, SettingsDialog, Footer (+ footer.test.tsx)
│       │   ├── catalog/              # ToolCard + ToolGrid (both in ToolCard.tsx), ToolChipRow, EmptyState
│       │   └── tool-kit/             # ToolPageShell, ToolErrorBoundary, ToolSkeleton, CopyButton,
│       │                             #   SplitPane, CodeTextarea, FileDropzone, ExecutionModeBadge,
│       │                             #   FavoriteButton, OptionsBar, SelectOption, ToggleOption,
│       │                             #   CodeEditor (lazy → CodeEditorInner, code-languages, language-loaders,
│       │                             #   languages/), SandboxFrame, JsRunner (+ tests)
│       ├── pages/                    # DashboardPage, CategoryPage, ToolHostPage, NotFoundPage
│       ├── registry/
│       │   ├── types.ts              # ToolDefinition, ToolCategory, ExecutionMode, CategoryMeta
│       │   ├── categories.ts         # Category list (display order) + lookup helpers
│       │   ├── index.ts              # import.meta.glob auto-registry + query helpers
│       │   └── index.test.ts         # Registry integrity test
│       ├── store/
│       │   ├── preferences.ts        # Zustand persisted store + export/import (Zod-validated)
│       │   └── preferences.test.ts
│       ├── lib/
│       │   ├── utils.ts              # cn() (clsx + tailwind-merge)
│       │   ├── format.ts             # formatNumber, formatBytes, getTextStats
│       │   ├── download.ts           # downloadText, downloadBlob
│       │   ├── theme.ts              # resolveTheme, applyTheme, onSystemThemeChange
│       │   ├── platform.ts           # isApplePlatform (⌘K vs Ctrl K)
│       │   ├── site.ts               # SITE_NAME ('Rhea')
│       │   ├── api-client.ts         # apiFetch + ApiError (uses @rhea/shared); used by the server tools
│       │   ├── pdf-thumbnails.ts     # Live PDF page previews (lazy pdfjs-dist + local worker)
│       │   ├── sandbox-console.ts    # Console capture protocol for the /sandbox/js-runner page
│       │   └── sql-ddl.ts            # Shared CREATE TABLE parser (D30)
│       ├── test/setup.ts             # jest-dom matchers + jsdom polyfills (matchMedia, ResizeObserver…)
│       └── tools/                    # Grouped by <category>/<slug> (1 inner folder = 1 tool; 87 tools, AGENTS.md §1)
│           ├── developer/            #   json-formatter, base64-codec, regex-tester, … 
│           ├── generators/           #   password-generator, … 
│           ├── image/ · pdf/ · network/ · productivity/
│           └── media/                #   media-downloader (server-async)
│
├── backend/                          # @rhea/backend (Fastify 5 API + BullMQ worker)
│   ├── prisma/                       #   schema.prisma + migrations (media_downloader, url_shortener); prisma.config.ts at package root
│   ├── scripts/build.mjs             #   esbuild bundle (inlines @rhea/shared, npm deps external)
│   ├── src/server.ts · src/worker.ts #   Two entrypoints → dist/server.js (API) and dist/worker.js (yt-dlp worker)
│   ├── src/app.ts                    #   buildApp(): Fastify instance, plugins, shared rate limiter, modules
│   ├── src/config/env.ts             #   Zod-validated environment
│   ├── src/plugins/error-handler.ts  #   RFC 9457 problem+json with `code`
│   ├── src/infra/                    #   net-guard (SSRF), egress-proxy, safe-fetch, runner (safe spawn), prisma, redis, logger
│   ├── src/modules/health/           #   GET /api/v1/health, /hello
│   ├── src/modules/media-downloader/ #   routes, service, extractor/ (yt-dlp), worker/ processors, repository, storage, queue
│   ├── src/modules/url-shortener/    #   routes, service, repository, target-guard, error-page (public /s/:code)
│   ├── src/generated/prisma/         #   Generated Prisma client (git-ignored; `pnpm --filter @rhea/backend db:generate`)
│   └── Dockerfile                    #   Targets: runner (API), worker (Debian + yt-dlp/ffmpeg/Deno), worker-dev, migrate
└── deploy/
    ├── docker-compose.yml            # tools-gateway (0.0.0.0:2222:80) + migrate + backend; --profile worker adds redis + worker
    ├── docker-compose.dev.yml        # Dev stack with hot reload (D32): Vite, tsx watch API + worker, throwaway MySQL/Redis
    ├── dev.Dockerfile                # Whole-workspace image for the dev stack
    └── nginx.conf                    # SPA fallback, caching, security headers + CSP, /healthz, /api/ and /s/ proxies, /sandbox/*
```

---

## 4. Dependency direction (who may import whom)

```text
frontend/src/tools/<cat>/<slug>/* ──► @/components/*, @/lib/*, @/registry/types, @rhea/shared, npm
frontend/src/{app,pages,components,store,lib}  ──►  each other, @rhea/shared, npm   (NEVER tools/*)
frontend/src/registry/index.ts  ──►  tools/*/*/meta.ts  (ONLY via import.meta.glob)
shared/  ──►  zod only            (no React, no @/*, no app packages)
backend/  ──►  @rhea/shared, npm   (NEVER frontend/)
```

- Enforced by `eslint-rules/tool-boundaries.js` plus `no-restricted-imports` sections in
  `eslint.config.js`. See `tools.md` §5 for the exact rule messages.
- Tool-kit components may import `@/store/preferences` (e.g. `FavoriteButton`) and
  `@/registry/categories`, but **never** `@/registry` (index). That would create a cycle:
  registry → meta → lazy index → tool-kit → registry.

---

## 5. Runtime flow (how a tool gets on screen)

1. **Build time:** `registry/index.ts` runs `import.meta.glob('../tools/*/*/meta.ts', { eager: true })`.
   Every `meta.ts` lands in the main bundle; every `index.tsx` becomes its own lazy chunk because
   `meta.ts` references it only through `lazy(() => import('./index'))`.
2. **Navigation:** the user opens `/tools/json-formatter` (link, sidebar, or ⌘K). TanStack Router
   matches the generic `/tools/$slug` route and renders `ToolHostPage`.
3. **Lookup:** `ToolHostPage` calls `getToolBySlug(slug)`. If it's unknown, it renders "Tool not found".
4. **Recents:** an effect calls `recordToolVisit(tool.id)` (persisted, capped at 8).
5. **Render:** `<ToolErrorBoundary key={slug} resetKey={slug}>` → `<Suspense fallback={<ToolSkeleton/>}>`
   → `<tool.component/>`. The chunk downloads on first visit. The tool renders
   `<ToolPageShell meta={toolMeta}>`, which provides the breadcrumb, badges, favorite toggle and
   `document.title`.
6. **Leaving:** the tool unmounts and its local state is garbage-collected.
