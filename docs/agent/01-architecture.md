# 01 — System Architecture & State Design

## 1. Architectural Vision

`tools.mydomain.dev` is a personal, self-hosted utility platform architected as a **client-first static SPA** that grows incrementally into a **modular monolith backend + isolated heavy worker tier** without ever requiring a rewrite.

### Three Execution Tiers

| Tier | Where It Runs | Introduced | Purpose & Examples |
| :--- | :--- | :--- | :--- |
| **1. Browser-Only** | User's browser (Main thread + Web Workers + Canvas + Web Crypto + lightweight WASM) | Phase 1–3 | Instant UX, zero server load, maximum privacy (inputs never leave device). Developer text/code tools, calculators, generators, client-side image resize/crop/compress/EXIF, small `pdf-lib` merge/split (<25 MB). |
| **2. Backend Synchronous** | Fastify 5 API container (`backend`) | Phase 4 | Fast native C/C++ operations (<3–5 sec) and CORS-restricted network checks: `sharp` batch image processing, `qpdf` medium PDF operations, HTTP header/DNS/SSL inspectors, lightweight AI text proxies. |
| **3. Background Workers** | Dedicated BullMQ Worker container + `redis:7-alpine` | Phase 5 | CPU/RAM-heavy or long-running tasks (>5 sec, up to 15+ min): Ghostscript PDF compression, Poppler PDF-to-Image, Tesseract OCR, FFmpeg video/audio conversion, `yt-dlp` downloads, heavy AI pipelines. |

### Why Static SPA (Vite + React 19) Over Next.js / SSR
- Utility tools operate on ephemeral user inputs in the browser (`localStorage`, `FileReader`, Canvas, Web Crypto, Web Workers).
- SSR adds hydration friction and consumes Node.js RAM on a home server with zero benefit for a personal workspace.
- Static assets served by Nginx behind Cloudflare Edge deliver sub-50 ms loads and consume ~20 MB RAM during Phases 1–3.

---

## 2. State Management Separation Rules

NEVER dump all application state into a single global store. Strictly separate state into four distinct layers:

1. **Tool Local State (`useState` / `useReducer` inside each tool):**
   - Tool inputs, outputs, validation errors, preview buffers, temporary UI toggles.
   - Automatically unmounted and garbage-collected when the user switches to another tool—essential when scaling to 100+ tools.
2. **Shareable Tool Options (URL Search Params via TanStack Router):**
   - Optional lightweight config parameters (e.g., `?indent=2`, `?mode=encode`) so configured tool states can be bookmarked.
3. **Persistent User Preferences (`zustand` + `persist` -> `localStorage`):**
   - Store ONLY lightweight shell preferences in `frontend/src/store/preferences.ts`:
     - `favorites: string[]` (array of tool IDs)
     - `recentTools: string[]` (ordered array of tool IDs, capped at 8)
     - `theme: 'system' | 'light' | 'dark'`
     - `sidebarCollapsed: boolean`
   - Provide JSON Export/Import in a Settings modal so users can transfer favorites across devices without accounts.
4. **Server / Async Job State (Phase 4+ — `@tanstack/react-query`):**
   - Do not install until Phase 4. Manages upload mutations, job status polling, and download links.

---

## 3. Target Repository Structure

Standard pnpm workspace monorepo. Repo-wide tooling lives at the root (ESLint config and rules,
repo scripts, `tsconfig.base.json`, TypeScript/ESLint devDependencies), and root scripts run across
packages with `pnpm -r`. Packages hold only their own build/dev/test setup. `frontend/` and
`backend/` never import each other: cross-project code goes through `shared/` (`@utilix/shared`).

```text
tools-platform/
├── package.json                      # Root scripts: dev, build, typecheck, lint, test, check, create-tool
├── pnpm-workspace.yaml               # frontend, shared (backend in Phase 4)
├── pnpm-lock.yaml
├── tsconfig.base.json                # Strict TS base extended by every package
├── eslint.config.js                  # Root flat config with per-package sections
├── eslint-rules/tool-boundaries.js   # Custom tool-isolation rule (frontend/src/tools)
├── scripts/create-tool.mjs           # CLI tool scaffolder
├── .vscode/                          # Workspace TS SDK + ESLint editor settings
├── .dockerignore                     # Docker build context = repo root
├── shared/                           # @utilix/shared: Zod API contracts (frontend + future backend)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts
│       ├── api.ts                    # API_BASE_PATH + RFC 9457 problem details
│       └── jobs.ts                   # Job status / job schema (Phase 5 ready)
├── frontend/                         # @utilix/frontend: Phase 1+ Vite + React 19 SPA
│   ├── index.html
│   ├── package.json                  # Scripts: dev, build, preview, typecheck, test
│   ├── tsconfig.json
│   ├── tsconfig.app.json
│   ├── tsconfig.node.json
│   ├── vite.config.ts
│   ├── components.json
│   ├── Dockerfile
│   └── src/
│       ├── main.tsx
│       ├── index.css
│       ├── app/
│       │   ├── App.tsx
│       │   ├── router.tsx            # TanStack Router code-based tree
│       │   └── providers.tsx         # Theme sync + Sonner Toaster
│       ├── components/
│       │   ├── ui/                   # shadcn/ui primitives
│       │   ├── layout/               # AppShell, Sidebar, TopBar, CommandSearch, ThemeToggle, SettingsDialog
│       │   └── tool-kit/             # Reusable utility blocks (ToolPageShell, SplitPane, CopyButton, etc.)
│       ├── store/
│       │   └── preferences.ts        # Zustand persisted store
│       ├── lib/
│       │   ├── utils.ts              # cn() helper + formatting helpers
│       │   └── api-client.ts         # Placeholder relative `/api/v1` helper for Phase 4
│       ├── registry/
│       │   ├── types.ts
│       │   ├── categories.ts
│       │   ├── index.ts              # import.meta.glob auto-discovery
│       │   └── index.test.ts         # Registry integrity test (unique slugs/ids, valid categories)
│       ├── pages/
│       │   ├── DashboardPage.tsx
│       │   ├── CategoryPage.tsx
│       │   ├── ToolHostPage.tsx
│       │   └── NotFoundPage.tsx
│       └── tools/                    # 100% isolated mini-tools (1 folder = 1 tool)
│           ├── json-formatter/
│           ├── base64-codec/
│           └── password-generator/
├── backend/                          # @utilix/backend in Phase 4 (depends on @utilix/shared); placeholder README now
└── deploy/
    ├── nginx.conf                    # Gateway: static SPA + future /api/ proxy (mounted read-only)
    └── docker-compose.yml            # Phase 1 gateway container (127.0.0.1:8080:80)
```
