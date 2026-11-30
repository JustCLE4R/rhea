# 01 — System Architecture & State Design

## 1. Architectural vision

`tools.yudistira.dev` is a personal, self-hosted utility platform. It starts as a **client-first
static SPA** and grows into a **modular-monolith backend + isolated heavy-worker tier** without a
rewrite. Each tool declares where it runs through `executionMode`.

### Three execution tiers

| Tier | `executionMode` | Where it runs | Introduced | Examples |
| :--- | :--- | :--- | :--- | :--- |
| **1. Browser-only** | `'browser'` | User's browser (main thread, Web Workers, Canvas, Web Crypto, light WASM) | Phase 1–3 | Formatters, encoders, generators, calculators, client-side image resize/EXIF, small `pdf-lib` merges (<25 MB). Inputs never leave the device. |
| **2. Backend synchronous** | `'server-sync'` | Fastify 5 API container (`backend/`) | Phase 4 | `sharp` batch images, `qpdf`, HTTP header/DNS/SSL inspectors (<3–5 s). |
| **3. Background workers** | `'server-async'` | BullMQ worker container + `redis:7-alpine` | Phase 5 | Ghostscript compression, Poppler, Tesseract OCR, FFmpeg, `yt-dlp` (>5 s, up to 15+ min). |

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
| 4 | **Server/job state** | `@tanstack/react-query` | Upload mutations, job polling, downloads | **Phase 4+ only; do not install before** |

---

## 3. Repository structure (as built)

Standard **pnpm workspace monorepo**. Repo-wide tooling lives at the root. Packages hold only their
own build/dev/test setup.

```text
.
├── package.json                      # Root scripts (pnpm -r …) + devDeps: typescript, eslint, plugins
├── pnpm-workspace.yaml               # packages: frontend, shared   (Phase 4: + backend)
├── pnpm-lock.yaml
├── tsconfig.base.json                # Strict compiler options (strict, noUncheckedIndexedAccess, …)
├── eslint.config.js                  # Root flat config: repo-wide → shared/ → frontend/ sections
├── eslint-rules/tool-boundaries.js   # Custom rule, configured with { srcDir: frontend/src }
├── scripts/create-tool.mjs           # Scaffolder (writes into frontend/src/tools/<category>/<slug>/)
├── .vscode/settings.json             # typescript.tsdk → workspace TS; ESLint flat config
├── .dockerignore                     # Context = repo root; excludes backend/, docs/, deploy/, node_modules
│
├── shared/                           # @utilix/shared (ships TS source; consumers compile it)
│   ├── package.json                  # exports "./src/index.ts"; dep: zod
│   ├── tsconfig.json                 # extends ../tsconfig.base.json
│   └── src/
│       ├── index.ts                  # re-exports api + jobs
│       ├── api.ts                    # API_BASE_PATH ('/api/v1'), problemDetailsSchema (RFC 9457)
│       └── jobs.ts                   # jobStatusSchema, jobSchema, enqueueJobResponseSchema
│
├── frontend/                         # @utilix/frontend
│   ├── index.html                    # Inline pre-mount theme script (zero-FOUC)
│   ├── package.json                  # Scripts: dev, build, preview, typecheck (tsc -b), test, test:watch
│   ├── vite.config.ts                # react + tailwind plugins, @ alias, vendor groups, Vitest config
│   ├── components.json               # shadcn/ui config (new-york, zinc, lucide)
│   ├── tsconfig.json                 # Solution file → tsconfig.app.json + tsconfig.node.json
│   ├── tsconfig.app.json             # src/ (DOM libs, vite/client types, @/* paths)
│   ├── tsconfig.node.json            # vite.config.ts (node types)
│   ├── Dockerfile                    # Multi-stage: pnpm build → nginx:stable-alpine
│   ├── public/favicon.svg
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
│       │   │                         #   ThemeToggle, SettingsDialog
│       │   ├── catalog/              # ToolCard + ToolGrid, ToolChipRow, EmptyState
│       │   └── tool-kit/             # ToolPageShell, ToolErrorBoundary, ToolSkeleton, CopyButton,
│       │                             #   SplitPane, CodeTextarea, FileDropzone, ExecutionModeBadge,
│       │                             #   FavoriteButton (+ tool-kit.test.tsx)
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
│       │   ├── site.ts               # SITE_NAME ('Utilix')
│       │   └── api-client.ts         # Phase 4 placeholder: apiFetch + ApiError (uses @utilix/shared)
│       ├── test/setup.ts             # jest-dom matchers + jsdom polyfills (matchMedia, ResizeObserver…)
│       └── tools/                    # Grouped by <category>/<slug> (1 inner folder = 1 tool)
│           ├── developer/
│           │   ├── json-formatter/
│           │   └── base64-codec/
│           ├── generators/
│           │   └── password-generator/
│           └── image/
│               └── image-resizer/
│
├── backend/                          # @utilix/backend (Fastify 5 API + BullMQ worker)
│   ├── prisma/                       #   schema.prisma + migrations (MySQL tools_db); prisma.config.ts at package root
│   ├── src/server.ts · src/worker.ts #   Two entrypoints → dist/server.js (API) and dist/worker.js (yt-dlp worker)
│   ├── src/infra/                    #   net-guard (SSRF), egress-proxy, runner (safe spawn), prisma, redis, logger
│   ├── src/modules/health/           #   GET /api/v1/health, /hello
│   ├── src/modules/media-downloader/ #   routes, service, extractor/ (yt-dlp), worker/ processors, repository, storage, queue
│   ├── src/generated/prisma/         #   Generated Prisma client (git-ignored; `pnpm --filter @utilix/backend db:generate`)
│   └── Dockerfile                    #   Targets: runner (API), worker (Debian + yt-dlp/ffmpeg/Deno), migrate
└── deploy/
    ├── docker-compose.yml            # tools-gateway (127.0.0.1:8080:80) + commented Phase 4/5 services
    └── nginx.conf                    # SPA fallback, caching, security headers, /healthz, future /api/
```

---

## 4. Dependency direction (who may import whom)

```text
frontend/src/tools/<cat>/<slug>/* ──► @/components/*, @/lib/*, @/registry/types, @utilix/shared, npm
frontend/src/{app,pages,components,store,lib}  ──►  each other, @utilix/shared, npm   (NEVER tools/*)
frontend/src/registry/index.ts  ──►  tools/*/*/meta.ts  (ONLY via import.meta.glob)
shared/  ──►  zod only            (no React, no @/*, no app packages)
backend/ (Phase 4)  ──►  @utilix/shared, npm   (NEVER frontend/)
```

- Enforced by `eslint-rules/tool-boundaries.js` plus `no-restricted-imports` sections in
  `eslint.config.js`. See `03-tool-development.md` §5 for the exact rule messages.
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
