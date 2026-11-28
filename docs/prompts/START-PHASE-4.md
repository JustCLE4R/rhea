# Prompt: Phase 4 — Backend API (Fastify + Prisma + aaPanel MySQL)

Copy everything below the line. Only use this when you are ready to start the backend.

---

Read `AGENTS.md`, `docs/agent/04-backend-and-database.md` (entire file, especially §5 "Phase 4
integration checklist"), `docs/agent/05-deployment-and-infra.md`, and `docs/agent/10-decisions.md`.

Implement Phase 4 in `backend/` as the `@utilix/backend` workspace package:
1. Follow `04` §5 steps 1–10 in order (package, workspace entry, tsconfig, root ESLint section,
   contracts in `@utilix/shared`, frontend wiring through `apiFetch`, Dockerfile with a repo-root
   context, compose `backend` profile, nginx `/api/` block, docs).
2. Scope for this phase: Fastify 5 bootstrap with graceful shutdown, Zod-validated env
   (`config/env.ts`), `GET /api/v1/health` (with a DB check), the RFC 9457 error handler, helmet and
   rate limiting, and Prisma 7 with `@prisma/adapter-mariadb` against `tools_db` via
   `host.docker.internal`. Upload and job modules come later unless listed here: [optional extra scope].
3. Security rules from `04` §4 are mandatory (no shell execution, UUID filenames, magic-byte checks,
   SSRF guards, no leaked internals in errors).
4. Never connect to, migrate, or modify the `minecraft` database. Never publish backend ports.
5. Don't commit secrets: provide `backend/.env.example`; keep `.env` git-ignored.

Before finishing: `pnpm check` passes; `docker compose -f deploy/docker-compose.yml config` is valid;
if Docker is available, bring up `--profile backend` and `curl http://127.0.0.1:8080/api/v1/health`.
Update `AGENTS.md` §1, `01-architecture.md` §3, `07-codebase-reference.md`, `06`, and `10`.
