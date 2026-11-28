# Prompt: Start Phase 1 — ✅ COMPLETED (kept for reference)

> Phase 1 is implemented (see `AGENTS.md` §1 and `docs/agent/06-roadmap-and-tasks.md`). Don't run
> this prompt again. For new work use `ADD-NEW-TOOL.md`, `START-PHASE-2.md`, or `START-PHASE-4.md`.
> It's kept so the original intent stays visible.

---

Read `AGENTS.md` and ALL documents inside `docs/agent/` before writing any code.

Execute **Phase 1: Platform Foundation** completely in this empty repository:
1. Initialize the `pnpm` workspace monorepo (root tooling: `package.json` scripts, `eslint.config.js`, `tsconfig.base.json`, `scripts/`; packages: `shared/`, `frontend/`), plus `backend/` (placeholder) and `deploy/`.
2. Set up React 19 + Vite + TypeScript (strict) + Tailwind CSS v4 (`@tailwindcss/vite`, `@import "tailwindcss";`) + shadcn/ui + TanStack Router + Zustand + Zod + Vitest + React Testing Library + ESLint (with cross-tool import isolation rules).
3. Implement the full responsive App Shell, FOUC-free dark mode, collapsible sidebar + mobile drawer, `Cmd+K` global fuzzy search, Dashboard (Favorites, Recently Used, Categories, Tool Grid), Settings dialog (Export/Import JSON), `import.meta.glob` zero-touch auto-registry, `<ToolErrorBoundary>`, and all `tool-kit` shared components specified in `docs/agent/02-frontend-guide.md`.
4. Implement `scripts/create-tool.mjs` (`pnpm create-tool`).
5. Implement all 3 Phase 1 starter tools (`json-formatter`, `base64-codec`, `password-generator`) following `docs/agent/03-tool-development.md` strictly, including pure `logic.ts` and comprehensive Vitest tests.
6. Create Phase 1 deployment files (`frontend/Dockerfile`, `deploy/nginx.conf`, `deploy/docker-compose.yml`) following `docs/agent/05-deployment-and-infra.md` and a concise root `README.md`.
7. Do NOT build `backend`, Prisma, MySQL, Redis, or BullMQ yet.

Before finishing, run and verify every check in `docs/agent/06-roadmap-and-tasks.md` (from the repo root):
- `pnpm install`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm build` (and confirm each starter tool generated its own lazy JS chunk in `frontend/dist/assets/`)
- Test `pnpm create-tool` on a temporary tool, verify it builds cleanly, then delete the temporary tool folder.
