# AGENTS.md — Personal Utility Platform (`tools.mydomain.dev`)

This repository is a self-hosted personal web utility platform designed to grow cleanly to **50–100+ independent mini-tools** without becoming a tightly coupled monolith.

Read this file first before planning, scaffolding, or editing code. Detailed domain rules live in `docs/agent/` — open the relevant doc before touching that subsystem.

---

## 1. Current Phase & Scope Guardrail

- **Active Phase:** **Phase 1 — Frontend Platform Foundation** (plus 3 starter tools and Phase 1 static Docker deployment).
- **Do NOT build in Phase 1:** Backend Fastify server (`backend`), Prisma schema/migrations, MySQL connection, Redis, BullMQ worker, authentication/accounts, or GraphQL/tRPC. Keep clean extension points for Phases 4–5 only.

---

## 2. Finalized Technology Stack

### Frontend (Phases 1–3 — Build Now)
- **Project Layout & Package Manager:** Standard `pnpm` workspace monorepo. Repo-wide tooling lives at the root (`eslint.config.js`, `eslint-rules/`, `scripts/`, `tsconfig.base.json`, TypeScript/ESLint devDependencies) and root scripts run across all packages (`pnpm -r`). Packages (`frontend/`, `shared/`, later `backend/`) hold only their own build/dev/test setup. Cross-project code goes through `shared/` (`@utilix/shared`), never direct imports between `frontend/` and `backend/`.
- **Language:** TypeScript (strict mode)
- **Framework & Build:** React 19 + Vite (static SPA — no Next.js, no SSR)
- **Styling & UI:** Tailwind CSS v4 (`@tailwindcss/vite` + `@import "tailwindcss";`, no `tailwind.config.js`), `shadcn/ui` (Radix primitives, `sonner`, `tw-animate-css`), `lucide-react`, `cmdk` (`Cmd+K` search)
- **Routing:** `@tanstack/react-router` (code-based routing auto-generated from tool registry)
- **State & Validation:**
  - Local React state for tool inputs/outputs (unmounts cleanly on route change)
  - URL search params (via TanStack Router) for shareable tool options when useful
  - `zustand` (`persist` -> `localStorage`) strictly for user preferences (`favorites`, `recentTools`, `theme`, `sidebarCollapsed`)
  - `zod` for schemas and validation
- **Testing & Quality:** Vitest, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, ESLint (with cross-tool import boundary rules)

### Backend, Database & Workers (Phases 4–5 — Future Reference Only)
- **Backend API:** Fastify 5 (Node.js + TypeScript modular monolith in `backend`)
- **Database:** Existing host aaPanel **MySQL 8** using a dedicated `tools_db` database & `tools_user` (strictly isolated from the server's existing `minecraft` CoreProtect database)
- **ORM:** Prisma 7 (pinned `prisma@7` + `@prisma/client@^7` + `@prisma/adapter-mariadb`)
- **Background Jobs:** BullMQ + `redis:7-alpine` container (Phase 5)
- **Native File/Media Engines:** `sharp`, `qpdf`, `Ghostscript` (`-dSAFER`), `poppler`, `Tesseract`, `FFmpeg`, `yt-dlp`
- **Hosting & Ingress:** Docker Compose (managed in aaPanel) + Nginx gateway (`127.0.0.1:8080:80`) + host `systemd` `cloudflared` tunnel routing `https://tools.mydomain.dev` (`/` -> frontend, `/api/*` -> backend)

---

## 3. Repository Map

```text
.
├── AGENTS.md                         # You are here (universal agent instructions)
├── CLAUDE.md                         # Claude Code entry shim -> AGENTS.md
├── .cursor/rules/project.mdc         # Cursor always-apply rule -> AGENTS.md
├── .gemini/settings.json             # Gemini CLI context config -> AGENTS.md
├── docs/
│   ├── agent/
│   │   ├── 01-architecture.md        # System tiers, state rules, full folder layout
│   │   ├── 02-frontend-guide.md      # React/Vite/Tailwind v4/shadcn/UI/tool-kit spec
│   │   ├── 03-tool-development.md    # Plug-and-play tool anatomy, auto-registry, CLI scaffold
│   │   ├── 04-backend-and-database.md# Phase 4–5 Fastify + Prisma 7 + MySQL 8 + BullMQ spec
│   │   ├── 05-deployment-and-infra.md# Docker Compose, Nginx gateway, Cloudflare Tunnel spec
│   │   └── 06-roadmap-and-tasks.md   # Phased build checklist, starter tools, full tool backlog
│   └── prompts/
│       ├── START-PHASE-1.md          # Kickoff prompt for Phase 1
│       └── ADD-NEW-TOOL.md           # Reusable prompt for adding tools #4–100+
├── package.json                      # Root scripts (pnpm -r) + repo-wide devDeps (TypeScript, ESLint)
├── pnpm-workspace.yaml               # frontend, shared (backend in Phase 4)
├── pnpm-lock.yaml
├── tsconfig.base.json                # Strict TS base extended by every package
├── eslint.config.js                  # Root flat config (per-package sections)
├── eslint-rules/tool-boundaries.js   # Custom tool-isolation rule for frontend/src/tools
├── scripts/create-tool.mjs           # CLI generator: pnpm create-tool <slug>
├── .vscode/                          # Workspace TS SDK + ESLint settings
├── .dockerignore                     # Docker build context = repo root
├── shared/                           # @utilix/shared: Zod API contracts (frontend + future backend)
├── frontend/                         # @utilix/frontend: Vite + React 19 SPA
│   └── Dockerfile                    # Static build -> nginx image
├── backend/                          # Phase 4+ Fastify API + workers (placeholder README in Phase 1)
└── deploy/                           # docker-compose.yml + nginx.conf (gateway, mounted read-only)
```

---

## 4. Mandatory Commands & Verification Workflow

Before finishing ANY task, run and confirm ALL relevant checks pass with zero errors. Run commands **from the repo root** (`pnpm check` runs typecheck + lint + test + build across all packages):

- Install dependencies: `pnpm install`
- Dev server: `pnpm dev`
- Type check: `pnpm typecheck`
- Lint (including cross-tool isolation): `pnpm lint`
- Unit & component tests: `pnpm test`
- Production build: `pnpm build`
- Scaffold a new tool: `pnpm create-tool <slug> --name "Tool Name" --category developer`

Never claim a task is complete if typecheck, lint, tests, or build fail or were skipped.

---

## 5. Non-Negotiable Architecture Rules

1. **Zero-Touch Tool Auto-Registration:**
   - Every tool lives in its own vertical-slice folder: `frontend/src/tools/<slug>/`.
   - `frontend/src/registry/index.ts` auto-discovers tools via `import.meta.glob<{ toolMeta: ToolDefinition }>('../tools/*/meta.ts', { eager: true })`.
   - Adding a new tool MUST NOT require editing router, sidebar, dashboard, or search files.
2. **Strict `meta.ts` vs. `index.tsx` Split (Anti-Bloat):**
   - `meta.ts` holds ONLY lightweight metadata + `component: lazy(() => import('./index'))`.
   - NEVER import heavy libraries (editors, PDF libs, image processors, crypto libs) or React UI code inside `meta.ts`.
   - Every tool MUST build into its own lazy-loaded JS chunk inside `frontend/dist/assets/`.
3. **Zero Cross-Tool Imports:**
   - Code inside `frontend/src/tools/<tool-a>/` MUST NEVER import from `frontend/src/tools/<tool-b>/`.
   - Enforce this via ESLint `no-restricted-imports`. Promote shared utilities to `src/components/tool-kit/` or `src/lib/`.
4. **Fault Isolation:**
   - Every tool renders inside `<ToolErrorBoundary>` and `<Suspense fallback={<ToolSkeleton />}>`. A crash in one tool must never crash the app shell.
5. **Pure Testable Logic:**
   - Put business logic in `logic.ts` (pure TypeScript, no React imports) with thorough Vitest coverage in `logic.test.ts`.
6. **Infrastructure & Security Rules:**
   - Serve frontend and future API on the **same origin** (`https://tools.mydomain.dev/` and `https://tools.mydomain.dev/api/*`). Never use a second-level subdomain like `backend.tools.mydomain.dev` (breaks Cloudflare Free Universal SSL).
   - Bind ONLY the Nginx gateway container to `127.0.0.1:8080:80`. Never publish host ports for backend, worker, or Redis containers.
   - Never modify, drop, or connect to the host's existing `minecraft` MySQL database.

---

## 6. Which Document to Read Before Acting

- **Setting up the repo or UI shell:** Read `docs/agent/01-architecture.md` and `docs/agent/02-frontend-guide.md`.
- **Creating or modifying any mini-tool:** Read `docs/agent/03-tool-development.md`.
- **Configuring Docker / Nginx / Cloudflare deployment:** Read `docs/agent/05-deployment-and-infra.md`.
- **Starting Phase 4 (Backend/MySQL) or Phase 5 (BullMQ/Workers):** Read `docs/agent/04-backend-and-database.md`.
- **Checking acceptance criteria and phase tasks:** Read `docs/agent/06-roadmap-and-tasks.md`.
