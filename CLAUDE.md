# CLAUDE.md

Read and strictly follow `@AGENTS.md`. It holds the current state, golden rules, commands, task router,
and definition of done. Then open the specific doc it routes you to under `docs/agent/`.

## Quick reminders for Claude Code
- Docs by topic:
  - Architecture, state layers, repo tree, dependency rules: `@docs/agent/01-architecture.md`
  - Frontend stack, config, shell, UI conventions, testing: `@docs/agent/02-frontend-guide.md`
  - Tool contract (adding/editing tools): `@docs/agent/03-tool-development.md`
  - Backend & aaPanel MySQL (Phase 4+ only): `@docs/agent/04-backend-and-database.md`
  - Deployment (Docker/Nginx/Cloudflare): `@docs/agent/05-deployment-and-infra.md`
  - Roadmap, checklists, backlog: `@docs/agent/06-roadmap-and-tasks.md`
  - API reference (registry, store, tool-kit props, lib, shared): `@docs/agent/07-codebase-reference.md`
  - Step-by-step recipes: `@docs/agent/08-recipes.md`
  - Known problems & fixes: `@docs/agent/09-troubleshooting.md`
  - Settled decisions (don't re-decide): `@docs/agent/10-decisions.md`
  - Testing patterns: `@docs/agent/11-testing-guide.md`
  - Tool UI archetypes, UX states, accessibility: `@docs/agent/12-ui-ux-and-accessibility.md`
  - Security & privacy rules: `@docs/agent/13-security-and-privacy.md`
  - Performance budgets & dependency policy: `@docs/agent/14-performance-and-dependencies.md`
  - Setup, git conventions, CI, maintenance, agent operating guide: `@docs/agent/15-workflow-and-maintenance.md`
  - Glossary: `@docs/agent/16-glossary.md`
- Never violate tool isolation (`meta.ts` stays lightweight, no cross-tool imports, lazy-loaded `index.tsx`).
- Run every command from the repo root. Before finishing any task, run `pnpm check` (typecheck + lint +
  test + build) and confirm it passes.
- After changing APIs, structure, commands, or decisions, update the matching doc (`08-recipes.md` §12).
