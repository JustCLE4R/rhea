---
name: rhea-deploy-ops
description: >-
  Maintain, validate, and verify Rhea production deployment on
  tools.yudistira.dev (Dockerfiles, Docker Compose default and --profile worker,
  deploy/nginx.conf reverse proxy, Content-Security-Policy SHA-256 hashes,
  .dockerignore, and GitHub Actions CI). Use whenever editing deployment files,
  frontend/index.html inline scripts, or preparing a server release.
---

> Claude Code mirror of `.agents/skills/rhea-deploy-ops/SKILL.md` (shared with Cursor/Codex/Gemini/Antigravity). When you change one, apply the same change to the other.

# Rhea Deployment & Release Operations

> **Part of a batch from `docs/plan.md`?** The `rhea-batch` skill is the workflow (orient, ask once, prove the user path, verify, record, report); this skill is the how-to for its area.

Operational checklist distilled from finalizing container builds, Nginx security hardening, CI workflows, and domain configuration for `tools.yudistira.dev`.

## Non-Negotiable Infrastructure Invariants

1. **Single host port**: ONLY `tools-gateway` exposes `"0.0.0.0:2222:80"`. Never publish ports on `backend`, `redis`, or `worker`.
2. **Same-origin routing**: `/` → static SPA, `/api/*` and the public `/s/*` short-link redirects → `http://backend:3000` over `tools_net`, `/sandbox/*` → static sandbox pages with their own CSP (D28). Never add a `backend.tools.yudistira.dev` DNS route.
3. **Keep `frontend/index.html` script CSP hash in sync**: `deploy/nginx.conf` enforces a hashed `Content-Security-Policy` matching the inline theme `<script>` inside `frontend/index.html` (LF line endings).

## Common Maintenance Procedures

### A. Updating Inline Script in `frontend/index.html`
1. Edit `frontend/index.html`.
2. Recompute the SHA-256 base64 digest on **LF-normalized** script contents:
   ```powershell
   node --input-type=module -e "import fs from 'node:fs'; import crypto from 'node:crypto'; const m = fs.readFileSync('frontend/index.html','utf8').match(/<script>([\s\S]*?)<\/script>/); console.log('sha256-' + crypto.createHash('sha256').update(m[1].replace(/\r\n/g,'\n'),'utf8').digest('base64'));"
   ```
3. Update **every** app `Content-Security-Policy` directive in `deploy/nginx.conf` (server block, `location /assets/`, and `location = /index.html`; the `/sandbox/*` pages have their own policies and the backend computes the `/s/*` error-page CSP itself in `url-shortener/error-page.ts` — Nginx does NOT inherit server-level `add_header` into locations that declare their own `add_header`).
4. Build and verify against `frontend/dist/index.html` too!

### B. Modifying Dockerfiles, `.dockerignore`, or Compose
- Both `frontend/Dockerfile` and `backend/Dockerfile` use the **repo root** as their Docker build context (both need `pnpm-lock.yaml` and `shared/`).
- Keep non-source folders (`.git`, `.github`, `.vscode`, `.cursor`, `.gemini`, `.agents`, `docs`, `deploy`, `**/.env*`) listed in `.dockerignore` so non-code edits never bust Docker build caches or leak secrets.
- In `deploy/docker-compose.yml`:
  - `backend` sets `env_file: { path: ../backend/.env, required: false }` and overrides `HOST: 0.0.0.0` + `PORT: "3000"` in `environment:` so `tools-gateway` can reach it even if a local `.env` sets `HOST=127.0.0.1`.
  - Keep `deploy/nginx.conf` using `resolver 127.0.0.11 valid=10s ipv6=off;` + `set $backend_upstream http://backend:3000;` so recreating `backend` never leaves Nginx holding a stale container IP.
  - Keep `text/javascript` and `application/wasm` in `gzip_types` for `.mjs` worker chunks (`pdf.worker.min-*.mjs`).
  - Keep `redis` and `worker` behind `profiles: ["worker"]`.

## Verification Commands

### Local Pre-Push Validation (Windows / CI mirror)
```powershell
pnpm.cmd check
# Validate both Compose profiles (use full plugin path if `docker compose` fails in sandbox):
& "C:\Program Files\Docker\Docker\resources\cli-plugins\docker-compose.exe" -f deploy/docker-compose.yml config --quiet
& "C:\Program Files\Docker\Docker\resources\cli-plugins\docker-compose.exe" -f deploy/docker-compose.yml --profile worker config --quiet
```

### Live Linux Server Deploy & Smoke Checks (`docs/design/deployment.md` §6)
```bash
git pull && docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml ps            # tools-gateway & tools-backend (healthy)
ss -tlnp | grep -E '2222|3000'                           # ONLY 0.0.0.0:2222 (never 3000)
curl -I http://127.0.0.1:2222                            # 200 OK + Content-Security-Policy
curl -s http://127.0.0.1:2222/api/v1/health              # {"status":"ok",...}
curl -s http://127.0.0.1:2222/api/v1/hello               # {"message":"Hello, World! ..."}
curl -s http://127.0.0.1:2222/tools/json-formatter | head -n 5   # index.html SPA fallback
curl -I http://127.0.0.1:2222/assets/does-not-exist.js   # 404 (not index.html)
```
