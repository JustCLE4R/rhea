---
name: rhea-backend-dev
description: >-
  Develop and test @rhea/backend (Fastify 5), @rhea/shared Zod contracts,
  Vite /api dev proxying, and Phase 4+ MySQL/upload endpoints in Rhea. Use
  when adding backend routes, modifying shared schemas, wiring server-sync or
  server-async tools, or integrating Prisma 7 with tools_db.
---

> Claude Code mirror of `.agents/skills/rhea-backend-dev/SKILL.md` (shared with Cursor/Codex/Gemini/Antigravity). When you change one, apply the same change to the other.

# Rhea Backend Developer

> **Part of a batch from `docs/plan.md`?** The `rhea-batch` skill is the workflow (orient, ask once, prove the user path, verify, record, report); this skill is the how-to for its area.

Workflow distilled from bootstrapping `@rhea/backend`, wiring `@rhea/shared`, and preserving strict monorepo and host database boundaries.

## Core Architecture & Constraints

1. **Same-origin API only**:
   - All routes mount under `API_BASE_PATH` (`'/api/v1'`) exported by `@rhea/shared`.
   - Local dev (`pnpm.cmd dev`): Vite proxies `/api/*` from `http://localhost:5173` → `http://127.0.0.1:3000` (`frontend/vite.config.ts`).
   - Production: Nginx proxies `/api/*` → `http://backend:3000` over `tools_net`. Never add CORS for a separate subdomain or create `backend.tools.yudistira.dev`.
2. **Strict monorepo boundaries** (`eslint.config.js`):
   - `@rhea/shared` stays framework-agnostic (Zod + pure TS only — no React, no Node-only APIs).
   - `backend/` never imports React or `frontend/`.
   - `frontend/` never imports `backend/`, and server tools call APIs via `apiFetch()` in `frontend/src/lib/api-client.ts` with `executionMode: 'server-sync' | 'server-async'`.
3. **TypeScript compatibility**:
   - Extend `../tsconfig.base.json` (`erasableSyntaxOnly: true` — no TS `enum` or constructor parameter properties).
   - Note that `@rhea/shared` exports raw `.ts` source with extensionless relative imports; `backend/scripts/build.mjs` bundles `@rhea/shared` inline into `backend/dist/server.js` using `esbuild` while keeping npm packages external.
4. **aaPanel MySQL 8 safety (Phase 4+)**:
   - **Never** touch the host `minecraft` database. Connect only to `tools_db` as `tools_user` via `host.docker.internal` (`@prisma/adapter-mariadb` + Prisma 7).
5. **Reuse the hardened infra (`backend/src/infra/`)** instead of re-implementing it:
   - `runner.ts` (`runProcess`: spawn with arg arrays, minimal env, timeout, output cap, process-group kill), `net-guard.ts` (`validatePublicHttpUrl`, `isPublicAddress`), `egress-proxy.ts` (pass `--proxy` to any URL-fetching binary), `prisma.ts`, `redis.ts` (blocking vs fail-fast), `logger.ts`.
   - Throw `HttpProblem` (or a module subclass like `MediaError`) for client-safe errors with a `code`. Media Downloader reference: `docs/design/media-downloader.md`.

## Step-by-Step Workflow

1. **Define contracts first in `shared/src/`**:
   - Add Zod schemas and exported types (e.g., `shared/src/api.ts`), re-export from `shared/src/index.ts`, and update `docs/design/codebase-reference.md` §7.
2. **Implement routes cleanly in `backend/src/`**:
   - Register routes via Fastify plugin modules under `backend/src/modules/<feature>/routes.ts`.
   - Keep `buildApp()` in `backend/src/app.ts` pure and testable with `trustProxy: true`.
   - Validate request params/query/body and env (`backend/src/config/env.ts`) with Zod; format client/server errors with RFC 9457 `application/problem+json` via `backend/src/plugins/error-handler.ts` (never leak filesystem paths or CLI stderr).
   - Invoke native binaries strictly via `execFile`/`spawn(..., { shell: false })` with argument arrays, enforce SSRF IP checks, validate magic bytes (`file-type`), and store files using UUID filenames only (`docs/design/backend-and-database.md` §4).
3. **Add dependencies safely on Windows**:
   - Use `pnpm.cmd --filter @rhea/backend add <pkg>` with `dangerouslyDisableSandbox: true` on the Bash/PowerShell call (root holds TypeScript & ESLint — never add them inside `backend/`).
   - Preserve `allowBuilds: { esbuild: false }` in `pnpm-workspace.yaml`; do not blanket-approve install scripts.
4. **Write Vitest tests using Fastify injection**:
   - Add route/config specs using `const app = await buildApp()` + `app.inject(...)` (runs under `environment: 'node'` without binding a host port, working cleanly even inside Windows sandboxes).

## Validation

Run from repo root:
```powershell
pnpm.cmd --filter @rhea/backend test
pnpm.cmd check
```
Update `AGENTS.md` §1 and `docs/plan.md` when completing backend milestones.
