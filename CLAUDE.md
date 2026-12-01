# CLAUDE.md

Read and strictly follow AGENTS.md and the persistent session memory, both imported below (auto-loaded):

@AGENTS.md
@.agents/rules/utilix-memory.md

## Claude Code skills (`.claude/skills/`)
Project skills are auto-discovered and invocable as `/utilix-tool-builder`, `/utilix-backend-dev`,
`/utilix-deploy-ops`. Load the matching one before starting that kind of task:
- `utilix-tool-builder`: add or change a browser tool under `frontend/src/tools/<category>/<slug>/`
- `utilix-backend-dev`: `backend/`, `shared/` contracts, `/api` proxy, Phase 4+ Prisma/MySQL
- `utilix-deploy-ops`: Dockerfiles, Compose, `deploy/nginx.conf`, CSP hash, `.dockerignore`, CI

They mirror `.agents/skills/` (used by Cursor/Codex/Gemini/Antigravity). When you change a skill,
update both copies. The handoff prompt for other agents is in `.agents/HANDOFF.md`.

## Quick reminders for Claude Code
- Docs by topic (open on demand; not auto-imported to save context):
  - Architecture, state layers, repo tree, dependency rules: `docs/agent/01-architecture.md`
  - Frontend stack, config, shell, UI conventions, testing: `docs/agent/02-frontend-guide.md`
  - Tool contract (adding/editing tools): `docs/agent/03-tool-development.md`
  - Backend & aaPanel MySQL (Phase 4+ only): `docs/agent/04-backend-and-database.md`
  - Deployment (Docker/Nginx/Cloudflare): `docs/agent/05-deployment-and-infra.md`
  - Roadmap, checklists, backlog: `docs/agent/06-roadmap-and-tasks.md`
  - API reference (registry, store, tool-kit props, lib, shared): `docs/agent/07-codebase-reference.md`
  - Step-by-step recipes: `docs/agent/08-recipes.md`
  - Known problems & fixes: `docs/agent/09-troubleshooting.md`
  - Settled decisions (don't re-decide): `docs/agent/10-decisions.md`
  - Testing patterns: `docs/agent/11-testing-guide.md`
  - Tool UI archetypes, UX states, accessibility: `docs/agent/12-ui-ux-and-accessibility.md`
  - Security & privacy rules: `docs/agent/13-security-and-privacy.md`
  - Performance budgets & dependency policy: `docs/agent/14-performance-and-dependencies.md`
  - Setup, git conventions, CI, maintenance, agent operating guide: `docs/agent/15-workflow-and-maintenance.md`
  - Glossary: `docs/agent/16-glossary.md`
  - Media Downloader backend (API, errors, SSRF model, config, yt-dlp updates): `docs/agent/17-media-downloader.md`
  - Run the full stack locally with hot reload: `docker compose -f deploy/docker-compose.dev.yml up --build --watch` → http://localhost:5173 (`05` §8, D32). In Git Bash run it from `/C/...` or via `(cd "$(pwd -W)" && …)` (`09` #24b)
- Never violate tool isolation (`meta.ts` stays lightweight, no cross-tool imports, lazy-loaded `index.tsx`).
- Run every command from the repo root. On Windows PowerShell use `pnpm.cmd`; `pnpm install`/`add`
  needs `dangerouslyDisableSandbox: true`. Before finishing any task, run `pnpm check` (typecheck +
  lint + test + build) and confirm it passes.
- After changing APIs, structure, commands, or decisions, update the matching doc (`08-recipes.md` §12).
