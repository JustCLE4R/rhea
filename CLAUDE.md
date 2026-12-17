# CLAUDE.md

Read [`AGENTS.md`](AGENTS.md) and [`docs/design/README.md`](docs/design/README.md) before doing any work in this repository. `AGENTS.md` and the owner's preferences are imported below (auto-loaded):

@AGENTS.md
@.agents/rules/rhea-memory.md

## Skills (`.claude/skills/`)

Load the matching skill before starting that kind of task (invocable as `/<name>`):

| Skill | Use it for |
| --- | --- |
| `rhea-batch` | Building, finishing, verifying or reporting a batch from `docs/plan.md`; the owner says "next", "lanjut", "build batch 4.6", "fix this finding" |
| `rhea-plan` | Adding, reordering, ticking or archiving batches in `docs/plan.md` |
| `rhea-audit` | Auditing finished work into `docs/audits/`, and writing review / fix / build prompts for the other agent |
| `rhea-tool-builder` | Adding or changing a browser tool under `frontend/src/tools/<category>/<slug>/` |
| `rhea-backend-dev` | `backend/`, `shared/` contracts, the `/api` proxy, Phase 4+ Prisma/MySQL |
| `rhea-deploy-ops` | Dockerfiles, Compose, `deploy/nginx.conf`, CSP hash, `.dockerignore`, CI |

They mirror `.agents/skills/` (used by Cursor/Codex/Gemini/Antigravity). When you change a skill, update both copies.

## Your role here (D34)

By default Claude Code is the **planner and auditor**: decisions, `docs/plan.md`, D-entries, design docs, audits and prompts for the other agent. Write code only when the owner asks for it in that task.

## Quick reminders

- Run every command from the repo root. On Windows PowerShell use `pnpm.cmd`; `pnpm install`/`add`
  needs `dangerouslyDisableSandbox: true`. Before finishing any task, run `pnpm check` (typecheck +
  lint + test + build) and confirm it passes.
- Run the full stack locally with hot reload: `docker compose -f deploy/docker-compose.dev.yml up --build --watch` → http://localhost:5173 (`docs/design/deployment.md` §8, D32). In Git Bash run it from `/C/...` or via `(cd "$(pwd -W)" && …)` (`docs/design/troubleshooting.md` #24b).
- After changing APIs, structure, commands, or decisions, update the matching doc (`docs/design/recipes.md` §12).
