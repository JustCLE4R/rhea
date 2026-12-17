# Backend, Database & Worker Architecture (Phases 4–5 Reference)

> **Related:** [media-downloader.md](media-downloader.md) · [deployment.md](deployment.md) · [security-and-privacy.md](security-and-privacy.md) · [decisions.md](../decisions.md). Index: [README.md](README.md).

> **Status (2026-12-17):** Phase 4 is live in the code. Two modules run on this layer:
> the **Media Downloader** (Prisma 7 + `tools_db` table `media_download_jobs`, Redis + BullMQ, the
> `worker` container; `media-downloader.md`, D22–D26) and the **URL Shortener** (`short_links`, public
> `/s/:code` redirects; D33). Both are **off by default** (`MEDIA_DOWNLOADER_ENABLED`, `URL_SHORTENER_ENABLED`)
> and not yet verified on the server (Batch 4.5). The module layout in §1 is the target; actual code
> lives in `backend/src/{app.ts,config,plugins,infra}` and `backend/src/modules/{health,media-downloader,url-shortener}/`.
>
> This document is the binding specification for the backend. New backend work is planned as batches in
> `docs/plan.md` (Phase 4: uploads in Batch 4.6, fast server-sync tools in Batch 4.7).
> `backend/` depends on `@rhea/shared` and never imports from `frontend/`.

---

## 1. Architectural Pattern: Modular Monolith + Isolated Worker

- **Single codebase (`backend`)** built with TypeScript + **Fastify 5**, packaged into two Docker entrypoints from one image:
  1. `dist/server.js` — HTTP API container (`cpus: "1.0"`, `memory: 512M`)
  2. `dist/worker.js` — Background Worker container (`cpus: "2.0"`, `memory: 2G`) bundling native CLI tools (`ffmpeg`, `ghostscript`, `poppler-utils`, `tesseract-ocr`, `yt-dlp`)
- **Do NOT split into microservices.** Use Fastify's native plugin encapsulation under `backend/src/modules/` to maintain strict module boundaries.

```text
backend/src/
├── server.ts            # Fastify bootstrap + graceful shutdown
├── worker.ts            # BullMQ worker bootstrap + strict concurrency caps
├── config/env.ts        # Zod env validation (fail-fast on boot)
├── infra/
│   ├── prisma.ts        # Prisma 7 client with @prisma/adapter-mariadb
│   ├── redis.ts         # ioredis connection for BullMQ
│   ├── storage.ts       # Ephemeral /data/tmp manager + TTL sweep
│   └── runner.ts        # Safe execFile wrapper (shell: false, timeouts)
├── plugins/             # helmet, rateLimit, multipart, RFC 9457 errorHandler
└── modules/
    ├── health/          # GET /api/v1/health
    ├── uploads/         # Chunked upload assembly + magic-byte validation
    ├── jobs/            # Job CRUD, SSE progress stream, artifact download
    ├── image/           # sharp batch operations (sync)
    ├── pdf/             # qpdf (sync) + Ghostscript / Poppler (async)
    ├── ocr/             # Tesseract OCR (async)
    ├── media/           # FFmpeg / yt-dlp (async)
    └── ai/              # Proxied AI utilities (rate-limited)
```

---

## 2. Database Specification: Existing aaPanel MySQL 8 + Prisma 7

The home server already runs **MySQL 8 via aaPanel**, storing an active 3.08 GB `minecraft` (CoreProtect) database. **We are NOT migrating to PostgreSQL and MUST NOT uninstall or modify MySQL's `minecraft` database.**

### Rules for Database Isolation & Connectivity
1. **Separate Database & User:** Create a dedicated `tools_db` and `tools_user` inside aaPanel (`Databases -> Add DB`). Never grant `tools_user` permissions on `minecraft`.
2. **Docker-to-Host Networking:**
   - Do NOT add a database container to `docker-compose.yml`.
   - In `docker-compose.yml`, add `extra_hosts: ["host.docker.internal:host-gateway"]` to `backend` and `worker`.
   - Connection string format:
     `DATABASE_URL="mysql://tools_user:<password>@host.docker.internal:3306/tools_db"`
   - In aaPanel -> Databases -> `tools_db` -> Permission: set **Specified IP** to `172.%`.
   - In aaPanel -> Security -> Firewall: allow TCP port `3306` **ONLY** from `172.16.0.0/12` (never `All IP` / `0.0.0.0/0`).
3. **ORM Pinning:**
   - Pin **Prisma 7** (`prisma@^7`, `@prisma/client@^7`, `@prisma/adapter-mariadb`) for production stability until Prisma 8 reaches GA and stabilizes.
   - Persist only data that truly requires a database: `Job` tracking (`id`, `toolId`, `status`, `progress`, `inputPath`, `outputPath`, `errorMessage`, `createdAt`, `expiresAt`), `UploadSession`, and optional future user/preset records.
4. **Migrations stay backward-compatible with the previous release (D41).** Every deploy runs `prisma migrate deploy`
   (the `migrate` service) with **no database backup**, and an automatic rollback puts the previous *code* back but
   cannot undo a migration. So the code of release N-1 must keep working on the schema of release N:
   - **Expand first, contract later.** Add tables, columns (nullable or with a default) and indexes in one deploy;
     remove or rename a column, change its type or make it required in a *later* deploy, once no running code uses the old shape.
   - Never drop or rename something the previous release reads or writes in the same deploy that stops using it.
   - Never edit a migration that has shipped (new migration instead). Data-destroying statements need the owner's explicit OK.

---

## 3. Background Processing (Phase 5): Redis + BullMQ

Because the server stays on MySQL 8 (and `pg-boss` requires PostgreSQL), Phase 5 introduces:
- **`redis:7-alpine`** container inside `docker-compose.yml` (~15–25 MB RAM, zero host ports published, private `tools_net` only).
- **BullMQ** for heavy job queues (`pdf-heavy`, `ocr`, `media-convert`, `media-download`).
- Strict concurrency limits (`concurrency: 1` or `2` per heavy queue) so video/OCR workloads never saturate the home server.
- Scheduled repeatable cleanup job every 15 minutes sweeping `/data/tmp` for expired uploads and output artifacts (default TTL: 60 minutes).

---

## 4. API Contract & Security Hardening Rules

### Same-Origin Versioned Endpoints (`/api/v1/*`)
Frontend calls relative paths (`/api/v1/...`) so there are zero CORS issues and Cloudflare Access cookies pass automatically:
- `GET /api/v1/health` — Liveness & DB check
- `POST /api/v1/uploads/init` & `PATCH /api/v1/uploads/:id/chunk` — **Chunked uploads (10–20 MB chunks)** mandatory to stay well below Cloudflare Free's **100 MB per-request body limit**
- `POST /api/v1/tools/:toolId/run` — Fast synchronous backend tools (<3–5 sec)
- `POST /api/v1/jobs` — Enqueues heavy tool job, validates options with shared Zod schemas from `@rhea/shared`, returns `202 Accepted` + `{ jobId }`
- `GET /api/v1/jobs/:jobId/events` — **Server-Sent Events (SSE)** live progress stream (`0–100%`)
- `GET /api/v1/jobs/:jobId/download` — Streams output artifact with `Content-Disposition: attachment`

### Non-Negotiable Security Rules
1. **No Shell Injection:** Always invoke native binaries (`ffmpeg`, `qpdf`, `gs`, `tesseract`, `yt-dlp`) via `child_process.execFile` / `spawn` with an explicit **argument array** and `shell: false`.
2. **Magic-Byte Validation:** Stream uploads directly to `/data/tmp/uploads/<uuid>` (never buffer large files in Node RAM) and validate true file type via magic bytes (`file-type`), ignoring client extensions.
3. **UUID Filenames Only:** Never write user-supplied filenames onto the server filesystem.
4. **Binary Sandboxing:** Pass `-dSAFER` to Ghostscript, enforce hard per-process timeouts, prefer `sharp` (`libvips`) over ImageMagick, and run worker containers as non-root.
5. **SSRF Protection:** For URL-fetching tools (`yt-dlp`, header/SSL inspectors), block RFC 1918 private IPs, loopback (`127.0.0.0/8`, `::1`), link-local (`169.254.0.0/16`), and metadata endpoints before fetching.
6. **RFC 9457 Errors:** Return structured `{ type, title, status, detail, requestId }` JSON errors; log full diagnostics with Pino internally and never leak raw CLI stderr or filesystem paths to clients.

---

## 5. Phase 4 integration checklist for this monorepo

> **Done (Batches 4.1–4.2).** Kept as the record of how `backend/` is wired into the workspace, and as
> the checklist for any new package. Where the code differs from a step, the code wins; the
> differences today: the build bundles with esbuild (`backend/scripts/build.mjs`); `@tanstack/react-query`
> was **not** installed (out of scope until the owner asks, `AGENTS.md` §1; server tools use `apiFetch` +
> local state); `backend` is a **default** Compose service (only `redis` + `worker` use `--profile worker`);
> `/api/` and `/s/` are active in `deploy/nginx.conf`. For a new backend module, follow the
> `rhea-backend-dev` skill.

Follow in order. Each step names the exact files.

1. **Package skeleton:** create `backend/package.json` with `"name": "@rhea/backend"`,
   `"type": "module"`, scripts `dev`, `build`, `start`, `typecheck`, `test` (root `pnpm -r` scripts
   pick these up automatically), and dependency `"@rhea/shared": "workspace:*"`. Add `fastify@^5`,
   `zod`, and the others via `pnpm --filter @rhea/backend add …`. Do **not** add TypeScript or
   ESLint there (they live at the root).
2. **Workspace:** add `"backend"` to `pnpm-workspace.yaml`, then run `pnpm install` at the root.
3. **TypeScript:** `backend/tsconfig.json` extends `../tsconfig.base.json` with `lib: ["ES2023"]`,
   `types: ["node"]`. Because the base sets `noEmit`, the build needs its own emit config
   (e.g. `tsconfig.build.json` with `noEmit: false`, `outDir: dist`) or a bundler (tsup/esbuild).
   Remember `erasableSyntaxOnly`: no enums or parameter properties.
4. **ESLint:** add a `backend/**/*.ts` section to the root `eslint.config.js` with
   `languageOptions.globals: globals.node` and `no-restricted-imports` forbidding `react*`,
   `@rhea/frontend`, and `../frontend/*`. Keep `shared/` restrictions as they are.
5. **Contracts first:** put every request/response schema in `shared/src/` (e.g. `tools.ts`,
   `uploads.ts`), export it from `shared/src/index.ts`, and validate on both sides. Errors use
   `problemDetailsSchema` (RFC 9457).
6. **Frontend wiring:** call the API only through `apiFetch(path, schema, init)` in
   `frontend/src/lib/api-client.ts` (relative `/api/v1`, same origin). Install
   `@tanstack/react-query` in `frontend` at this point (state layer 4). Server-backed tools set
   `executionMode: 'server-sync' | 'server-async'`; `ExecutionModeBadge` already renders "Server".
7. **Docker:** create `backend/Dockerfile` with the **repo root** as build context (mirror
   `frontend/Dockerfile`: copy root manifests + `shared/` + `backend/`, then
   `pnpm install --frozen-lockfile --filter "@rhea/backend..."`). Remove `backend` from
   `.dockerignore`'s exclusion list. Run as a non-root user.
8. **Compose & gateway:** uncomment the `backend` (and in Phase 5 `redis`/`worker`) services in
   `deploy/docker-compose.yml`. They use `profiles`, have **no `ports:`**, use
   `extra_hosts: ["host.docker.internal:host-gateway"]` for MySQL, and set `env_file: ../backend/.env`
   (never commit `.env`). Uncomment `location /api/` in `deploy/nginx.conf`.
9. **Docs:** update `AGENTS.md` §1 (current state), `architecture.md` §3 tree,
   `codebase-reference.md` (new shared schemas), `docs/decisions.md`, and tick `docs/plan.md`.
10. **Verify:** `pnpm check` passes; `docker compose -f deploy/docker-compose.yml up -d --build`
    (the backend is a default service now; `--profile backend` no longer exists);
    `curl -s http://127.0.0.1:2222/api/v1/health`.
