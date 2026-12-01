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

## Local development with Docker (hot reload)

[`deploy/docker-compose.dev.yml`](deploy/docker-compose.dev.yml) runs the whole stack on your machine with hot
reload: Vite (frontend, HMR), the Fastify API and the media worker (both `tsx watch`), plus a throwaway MySQL
and Redis. The Media Downloader is switched on. **Development only; never use this file on the server.**
Docker Desktop must be running, and stop any host `pnpm dev` first (both use port 5173).

Define a `dcd` ("docker compose dev") helper once, from the repo root:

```bash
# Git Bash (MSYS2 / UCRT64), WSL, macOS, Linux
dcd() { (cd "$(pwd -W 2>/dev/null || pwd)" && docker compose -f deploy/docker-compose.dev.yml "$@"); }
```

```powershell
# PowerShell
function dcd { docker compose -f deploy/docker-compose.dev.yml @args }
```

The `pwd -W` part matters in Git Bash: from a lowercase `/c/...` directory, Compose's builder refuses to read
the Dockerfiles ("additional privileges requested: pass --allow=fs.read=..."). Put the line in `~/.bashrc`
(Bash) or `$PROFILE` (PowerShell) to keep it; run it from the repo root. Then:

```bash
dcd up --build --watch       # build, start, and sync your edits into the containers (Ctrl+C stops)
dcd up -d --build && dcd watch --no-up   # same, but containers keep running after Ctrl+C
dcd ps                       # mysql/redis/backend healthy, frontend + worker up
dcd logs -f backend worker
dcd down                     # stop (add -v to wipe the dev MySQL data + downloaded files)
```

Open http://localhost:5173. While watch is running:

| You change | What happens |
| --- | --- |
| `frontend/**`, `shared/src/**` | Synced; Vite hot-reloads the page |
| `backend/src/**`, `shared/src/**` | Synced; `tsx watch` restarts the API and worker |
| `backend/prisma/**` | Synced + restart: the API applies migrations and regenerates the client |
| any `package.json`, `pnpm-lock.yaml`, `backend/Dockerfile` | That image is rebuilt and the container recreated |

Without watch, edits are not picked up. The dev stack has no Nginx gateway, so the CSP and `/sandbox/*` security
headers are **not** applied. To test those, build the production stack (`docker compose -f deploy/docker-compose.yml
--profile worker up -d --build`, http://127.0.0.1:2222; it needs a reachable MySQL in `backend/.env`).


## Deployment

The command below is for the **server** (production). `tools-gateway` (Nginx) serves the static frontend build and reverse-proxies `/api/*` over the
private `tools_net` Docker network to `backend` (`@utilix/backend`). Only `tools-gateway` binds a
host port (`0.0.0.0:2222`), where host `cloudflared` routes `https://tools.yudistira.dev`.

```bash
docker compose -f deploy/docker-compose.yml up -d --build

ss -tlnp | grep 2222                                     # shows 0.0.0.0:2222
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
