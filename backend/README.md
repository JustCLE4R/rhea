# `@utilix/backend` — Fastify 5 API

Modular-monolith backend for Utilix (`tools.yudistira.dev`), sharing Zod API contracts via `@utilix/shared`.

## Current Endpoints

- `GET /api/v1/hello` — Starter greeting endpoint (`?name=Utilix` optional)
- `GET /api/v1/health` — Liveness health check
- Unknown routes & errors return RFC 9457 `application/problem+json` payloads

## Commands (run from repo root)

```bash
pnpm dev                                   # Starts frontend (:5173, proxying /api) + backend (127.0.0.1:3000)
pnpm --filter @utilix/backend dev          # Run backend watch server alone
pnpm --filter @utilix/backend test         # Run backend Vitest suite
pnpm --filter @utilix/backend build        # Bundle dist/server.js
pnpm check                                 # Full monorepo typecheck + lint + test + build
```
