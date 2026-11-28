# @utilix/shared

API contracts (Zod schemas + inferred types) shared by `frontend/` and the future `backend/`, so both
sides validate the same shapes:

- `api.ts`: `API_BASE_PATH` (`/api/v1`, same origin) and the RFC 9457 `problemDetailsSchema`
- `jobs.ts`: background job status and `jobSchema` / `enqueueJobResponseSchema` (Phase 5)

Keep it framework-agnostic: no React and no Node-only APIs. Consumers depend on it with
`"@utilix/shared": "workspace:*"`. It ships TypeScript source (no build step), and each consumer's
bundler or compiler handles it.

```bash
pnpm typecheck   # or run `pnpm typecheck` / `pnpm lint` from the repo root
```
