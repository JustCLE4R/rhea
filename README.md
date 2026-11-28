# Utilix — personal web utility platform

A self-hosted collection of fast, private mini-tools (`tools.mydomain.dev`), built to grow to
100+ tools without turning into a tightly coupled monolith. **Phase 1** is a static React SPA:
every starter tool runs entirely in the browser.

> Working on this repo with an AI agent? Start with [`AGENTS.md`](AGENTS.md) and [`docs/agent/`](docs/agent/).

## Repository layout

A standard pnpm workspace monorepo. Repo-wide tooling lives at the root; packages hold only their
own build, dev, and test setup.

```text
package.json         root scripts (run across all packages) + TypeScript/ESLint devDependencies
pnpm-workspace.yaml  frontend, shared (backend in Phase 4)
tsconfig.base.json   strict TypeScript base extended by every package
eslint.config.js     one flat config for the whole repo (+ eslint-rules/ for tool isolation)
scripts/             repo scripts (create-tool.mjs)
shared/              @utilix/shared: Zod API contracts used by frontend and the future backend
frontend/            @utilix/frontend: Vite + React 19 SPA                → see frontend/README.md
backend/             Phase 4+ Fastify API + workers (placeholder)         → see backend/README.md
deploy/              docker-compose.yml + nginx.conf (gateway: serves frontend, later proxies /api)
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

## Deployment (Phase 1)

A single Nginx container serves the static frontend build, bound to loopback only. A host
`cloudflared` tunnel routes `https://tools.mydomain.dev` to `http://127.0.0.1:8080`.

```bash
docker compose -f deploy/docker-compose.yml up -d --build

ss -tlnp | grep 8080                                     # must show 127.0.0.1:8080
curl -I http://127.0.0.1:8080                            # 200 OK
curl -s http://127.0.0.1:8080/tools/json-formatter | head -n 5   # SPA fallback returns index.html
```

The image is built from the repo root with `frontend/Dockerfile` (the frontend needs `shared/`). The gateway config (`deploy/nginx.conf`) is mounted
read-only by compose. It gives hashed `/assets/` an immutable cache, keeps `index.html` uncached, and
has a commented same-origin `/api/` proxy block for Phase 4. Backend, worker, and Redis services are
documented (commented) in the compose file and must never publish host ports. See
[`docs/agent/05-deployment-and-infra.md`](docs/agent/05-deployment-and-infra.md).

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
