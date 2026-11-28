# CLAUDE.md

Read and strictly follow `@AGENTS.md` and the modular specifications under `docs/agent/`.

## Quick Reminders for Claude Code
- Always inspect the relevant file in `docs/agent/` before writing code:
  - Architecture & state: `@docs/agent/01-architecture.md`
  - Frontend & UI system: `@docs/agent/02-frontend-guide.md`
  - Adding/editing tools: `@docs/agent/03-tool-development.md`
  - Backend & aaPanel MySQL (Phase 4+): `@docs/agent/04-backend-and-database.md`
  - Deployment & Nginx/Docker: `@docs/agent/05-deployment-and-infra.md`
  - Roadmap & checklists: `@docs/agent/06-roadmap-and-tasks.md`
- Never violate tool isolation (`meta.ts` stays lightweight, no cross-tool imports, lazy-loaded `index.tsx`).
- Before finishing any task, run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` from the repo root (or `pnpm check`, which runs all four) and confirm all pass.
