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

## Roadmap

Phase 2–3 add more browser tools; Phase 4 adds a Fastify API (aaPanel MySQL 8 via Prisma 7);
Phase 5 adds BullMQ workers for heavy jobs. See [`docs/agent/06-roadmap-and-tasks.md`](docs/agent/06-roadmap-and-tasks.md).
