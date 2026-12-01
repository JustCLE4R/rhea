# Utilix — personal web utility platform

A self-hosted collection of fast, private mini-tools (`tools.yudistira.dev`), built to grow to
100+ tools without turning into a tightly coupled monolith. Includes 72 browser-only tools plus a
same-origin Fastify 5 API (`@utilix/backend`).

> Working on this repo with an AI agent? Start with [`AGENTS.md`](AGENTS.md) and [`docs/agent/`](docs/agent/).

## Repository layout

A standard pnpm workspace monorepo. Repo-wide tooling lives at the root; packages hold only their
own build, dev, and test setup.

```text
package.json         root scripts (run across all packages) + TypeScript/ESLint devDependencies
pnpm-workspace.yaml  frontend, shared, backend
tsconfig.base.json   strict TypeScript base extended by every package
eslint.config.js     one flat config for the whole repo (+ eslint-rules/ for tool isolation)
scripts/             repo scripts (create-tool.mjs)
shared/              @utilix/shared: Zod API contracts used by frontend and backend
frontend/            @utilix/frontend: Vite + React 19 SPA + Dockerfile   → see frontend/README.md
backend/             @utilix/backend: Fastify 5 API + Dockerfile          → see backend/README.md
deploy/              docker-compose.yml + nginx.conf (gateway: SPA + /api/ reverse proxy + CSP)
docs/                architecture and agent specifications
```

## Quick start

Requires Node ≥ 22 and pnpm (`corepack enable` or `npm i -g pnpm`). Run everything from the repo root.

| Command | What it does |
| --- | --- |
| `pnpm install` | Install all workspace packages |
| `pnpm dev` | Start every package's dev server (frontend at http://localhost:5173) |
| `pnpm build` | Build every package |
| `pnpm typecheck` | Type-check every package |
| `pnpm lint` | ESLint across the repo, including tool-isolation rules |
| `pnpm test` | Run every package's tests |
| `pnpm check` | typecheck + lint + test + build (run before finishing any change) |
| `pnpm create-tool <slug>` | Scaffold a new frontend tool |

To target one package, use pnpm's filter, e.g. `pnpm --filter @utilix/frontend preview`.

## Local testing with Docker

Use this to test the full stack on your machine (Docker Desktop must be running). It layers
[`deploy/docker-compose.local.yml`](deploy/docker-compose.local.yml) on top of the production file: a throwaway
MySQL container replaces the server's aaPanel database, and the Media Downloader is switched on.
**Never use the local file on the server.**

First define a `dcl` ("docker compose local") helper in your shell, from the repo root:

```bash
# Git Bash (MSYS2 / UCRT64), WSL, macOS, Linux
dcl() { docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.local.yml --profile worker "$@"; }
```

```powershell
# PowerShell
function dcl { docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.local.yml --profile worker @args }
```

To keep it across terminals, put the line in `~/.bashrc` (Bash) or `$PROFILE` (PowerShell); it uses
relative paths, so run it from the repo root. Then, in either shell:

```bash
dcl up -d --build                       # build changed images + recreate only what changed
dcl ps                                  # everything healthy? (migrate shows "Exited (0)")
dcl logs -f tools-gateway backend worker
dcl down                                # stop (add -v to wipe local MySQL data + downloaded files)
```

Open http://127.0.0.1:2222 and hard-refresh (Ctrl+Shift+R) after a rebuild. To rebuild only part of the stack:

| You changed | Run |
| --- | --- |
| Frontend / tools / `shared/` | `dcl up -d --build tools-gateway` |
| `deploy/nginx.conf` only (mounted, no rebuild needed) | `dcl restart tools-gateway` |
| API code (`backend/src`) | `dcl up -d --build backend` |
| Worker, yt-dlp version, `backend/Dockerfile` | `dcl up -d --build worker` |
| Prisma schema / migrations | `dcl up -d --build migrate backend worker` |
| A change that does not show up | `dcl build --no-cache <service>` then `dcl up -d` |

For quick UI work without Docker, `pnpm dev` (http://localhost:5173) is faster.

## Deployment

The command below is for the **server** (production). `tools-gateway` (Nginx) serves the static frontend build and reverse-proxies `/api/*` over the
private `tools_net` Docker network to `backend` (`@utilix/backend`). Only `tools-gateway` binds a
host port (`127.0.0.1:2222`), where host `cloudflared` routes `https://tools.yudistira.dev`.

```bash
docker compose -f deploy/docker-compose.yml up -d --build

ss -tlnp | grep 2222                                     # must show 127.0.0.1:2222 only
curl -I http://127.0.0.1:2222                            # 200 OK + CSP & security headers
curl -s http://127.0.0.1:2222/api/v1/health              # {"status":"ok","service":"@utilix/backend",...}
curl -s http://127.0.0.1:2222/api/v1/hello               # {"message":"Hello, World! ..."}
curl -s http://127.0.0.1:2222/tools/json-formatter | head -n 5   # SPA fallback returns index.html
```

Both `frontend/Dockerfile` and `backend/Dockerfile` build from the repo root (both consume `shared/`).
`deploy/nginx.conf` is mounted read-only by compose, giving hashed `/assets/` an immutable cache,
keeping `index.html` uncached, enforcing `Content-Security-Policy`, and proxying `/api/` to
`http://backend:3000`. Phase 5 `redis` and `worker` services stay opt-in behind `--profile worker`
and publish zero host ports. See [`docs/agent/05-deployment-and-infra.md`](docs/agent/05-deployment-and-infra.md).

## Documentation

| Read | For |
| --- | --- |
| [`AGENTS.md`](AGENTS.md) | Start here: current state, rules, commands, task router (written for AI agents, useful for humans) |
| [`docs/agent/01-architecture.md`](docs/agent/01-architecture.md) | Architecture, state layers, repo tree |
| [`docs/agent/02-frontend-guide.md`](docs/agent/02-frontend-guide.md) | Frontend stack, shell, UI conventions, testing |
| [`docs/agent/03-tool-development.md`](docs/agent/03-tool-development.md) | How tools work and how to build one |
| [`docs/agent/07-codebase-reference.md`](docs/agent/07-codebase-reference.md) | API reference (registry, store, tool-kit, lib, shared) |
| [`docs/agent/08-recipes.md`](docs/agent/08-recipes.md) | Step-by-step how-tos |
| [`docs/agent/09-troubleshooting.md`](docs/agent/09-troubleshooting.md) | Known problems and fixes |
| [`docs/agent/10-decisions.md`](docs/agent/10-decisions.md) | Why things are the way they are |
| [`docs/agent/11-testing-guide.md`](docs/agent/11-testing-guide.md) | What to test and how |
| [`docs/agent/12-ui-ux-and-accessibility.md`](docs/agent/12-ui-ux-and-accessibility.md) | Tool layouts, UX states, accessibility |
| [`docs/agent/13-security-and-privacy.md`](docs/agent/13-security-and-privacy.md) | Privacy promise and security rules |
| [`docs/agent/14-performance-and-dependencies.md`](docs/agent/14-performance-and-dependencies.md) | Bundle budgets and dependency policy |
| [`docs/agent/15-workflow-and-maintenance.md`](docs/agent/15-workflow-and-maintenance.md) | Setup, git conventions, CI, maintenance |
| [`docs/agent/16-glossary.md`](docs/agent/16-glossary.md) | Terminology |
| [`docs/prompts/`](docs/prompts/) | Copy-paste prompts for AI agents (add a tool, start Phase 2 / 4) |

## Roadmap

Phase 2–3 add more browser tools; Phase 4 adds a Fastify API (aaPanel MySQL 8 via Prisma 7);
Phase 5 adds BullMQ workers for heavy jobs. See [`docs/agent/06-roadmap-and-tasks.md`](docs/agent/06-roadmap-and-tasks.md).
