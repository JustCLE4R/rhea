# `@utilix/backend` — Fastify 5 API + BullMQ worker

Modular-monolith backend for Utilix (`tools.yudistira.dev`), sharing Zod API contracts via `@utilix/shared`.
Two entrypoints from one codebase: `dist/server.js` (HTTP API) and `dist/worker.js` (background worker).

## Endpoints

- `GET /api/v1/hello` — Starter greeting endpoint (`?name=Utilix` optional)
- `GET /api/v1/health` — Liveness health check
- `/api/v1/media-downloader/*` — Media Downloader (`platforms`, `health`, `inspect`, `jobs`, `jobs/:id`, `jobs/:id/file`);
  off unless `MEDIA_DOWNLOADER_ENABLED=true`. Full reference: [`docs/agent/17-media-downloader.md`](../docs/agent/17-media-downloader.md)
- Unknown routes & errors return RFC 9457 `application/problem+json` payloads (with a machine-readable `code` where applicable)

## Commands (run from repo root)

```bash
pnpm dev                                         # Frontend (:5173, proxying /api) + backend API (127.0.0.1:3000)
pnpm --filter @utilix/backend dev                # API watch server alone
pnpm --filter @utilix/backend dev:worker         # Worker watch process (needs Redis, MySQL, yt-dlp locally)
pnpm --filter @utilix/backend test               # Vitest suite (mocked; no network, Redis, MySQL or yt-dlp needed)
pnpm --filter @utilix/backend test:smoke         # Optional live yt-dlp smoke test (MEDIA_DOWNLOADER_SMOKE=1)
pnpm --filter @utilix/backend db:generate        # Generate the Prisma client (git-ignored src/generated/)
pnpm --filter @utilix/backend db:migrate:deploy  # Apply migrations (DATABASE_URL → tools_db only)
pnpm --filter @utilix/backend build              # prisma generate + bundle dist/server.js and dist/worker.js
pnpm check                                       # Full monorepo typecheck + lint + test + build
```

## Schema changes

Edit `prisma/schema.prisma`, then create a migration. With a dev MySQL database (never `minecraft`),
use `pnpm exec prisma migrate dev --name <name>`. Without one, diff the last committed schema offline
(diffing the migrations folder itself would need a shadow database):

```bash
cd backend
git show HEAD:backend/prisma/schema.prisma > /tmp/schema.prev.prisma
mkdir prisma/migrations/<timestamp>_<name>
pnpm exec prisma migrate diff --from-schema /tmp/schema.prev.prisma --to-schema prisma/schema.prisma --script \
  > prisma/migrations/<timestamp>_<name>/migration.sql
```

The `migrate` Compose service applies pending migrations before the API starts.
