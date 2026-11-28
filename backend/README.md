# backend/ (Phase 4+, not started)

Reserved for the Fastify 5 modular-monolith API and BullMQ worker. Don't add code, a Prisma schema,
or Redis config during Phases 1–3.

When Phase 4 starts:

1. Follow the binding spec in [`docs/agent/04-backend-and-database.md`](../docs/agent/04-backend-and-database.md).
2. Create the package here as `@utilix/backend` (its own dev/build/test/typecheck scripts, extending
   `../tsconfig.base.json`) and add `"backend"` to the root `pnpm-workspace.yaml`.
3. Depend on `@utilix/shared` (`"workspace:*"`) for API contracts (RFC 9457 problem details, job
   schema). Never import code from `frontend/`.
4. Add `backend/Dockerfile` (build context: repo root, like `frontend/Dockerfile`), then enable the
   `backend` / `worker` services in `deploy/docker-compose.yml` (zero host ports) and the `/api/`
   proxy block in `deploy/nginx.conf`.
