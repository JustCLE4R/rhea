# 05 — Deployment & Network Architecture

**Source of truth:** the files themselves (`frontend/Dockerfile`, `deploy/nginx.conf`,
`deploy/docker-compose.yml`, `.dockerignore`). This doc explains *why* they look the way they do
and how to operate them. If you change a file, update the matching section here.

> **Status:** the config has been validated (`docker compose config`), and the Dockerfile's
> install/build steps have been reproduced outside Docker. The image itself **has not been built or
> run yet**, so do the §6 checks on the first real deploy and record the result in `AGENTS.md` §1.

---

## 1. Network topology

```text
Browser ──HTTPS──► Cloudflare edge ──tunnel──► host systemd `cloudflared`
                                                   │  http://127.0.0.1:8080
                                                   ▼
                                    tools-gateway (nginx, Docker, 127.0.0.1:8080 → :80)
                                       ├── /            → static SPA (frontend/dist baked into image)
                                       ├── /healthz     → 200 "ok"
                                       └── /api/*       → http://backend:3000   (Phase 4, over tools_net)
```

- **Host:** Linux home server with **aaPanel** (manages Docker Compose and MySQL 8) and
  **`cloudflared` as a systemd service**.
- **Same origin only:** `/` = SPA, `/api/*` = backend. **Never** create `backend.tools.mydomain.dev`:
  Cloudflare Free Universal SSL covers only one subdomain level (`*.mydomain.dev`).
- **One loopback port:** only `tools-gateway` publishes `"127.0.0.1:8080:80"`. Never `8080:80` or
  `0.0.0.0:8080:80`, because Docker's iptables rules bypass UFW. `backend`, `worker`, `redis` publish **no** ports.
- **Cloudflare dashboard** → Networking → Tunnels → Routes → Published application:
  subdomain `tools`, domain `mydomain.dev`, type `HTTP`, URL `127.0.0.1:8080` (explicit IPv4, not `localhost`).

---

## 2. Image build: `frontend/Dockerfile`

- **Build context = repo root** (the frontend depends on `shared/` via the workspace). Build with
  `docker build -f frontend/Dockerfile -t tools-gateway .` or through compose.
- **Stage 1 (`node:24-alpine`):** `corepack enable` (pnpm version from root `packageManager`) →
  copy root manifests (`package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig.base.json`)
  and the `shared/` + `frontend/` `package.json`s → `pnpm install --frozen-lockfile --filter "@utilix/frontend..."`
  (BuildKit cache mount for the pnpm store) → copy `shared/` and `frontend/` → `pnpm --filter @utilix/frontend build`.
  Manifests are copied before sources so the dependency layer stays cached.
- **Stage 2 (`nginx:stable-alpine`):** copies only `frontend/dist`. **No nginx config is baked in**:
  compose mounts `deploy/nginx.conf`. Running the image without that mount serves nginx's default
  config: no SPA fallback, no `/healthz`.
- `.dockerignore` (root) excludes `node_modules`, `dist`, `.git`, `docs`, `backend`, `deploy`, env files.
  When the backend gets a Dockerfile, stop excluding `backend/` (see `04` §5).
- Root devDependencies (ESLint, TypeScript) are **not** installed in the image (`--filter` skips
  the root); `vite build` doesn't need them.

---

## 3. Gateway config: `deploy/nginx.conf`

| Location | Behaviour | Why |
| --- | --- | --- |
| `server` level | `server_tokens off`, `client_max_body_size 25m`, gzip for text/JS/CSS/JSON/SVG, security headers (`X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`) | Baseline hardening; 25 MB matches the planned upload chunk size (Cloudflare Free caps requests at 100 MB) |
| `= /healthz` | `return 200 "ok"`, no access log | Compose healthcheck |
| `/assets/` | `try_files $uri =404`, `Cache-Control: public, max-age=31536000, immutable` | Vite assets are content-hashed. A missing chunk must 404, **not** fall back to HTML (a stale tab would otherwise receive `index.html` as JS) |
| `= /index.html` | `Cache-Control: no-cache` | New deploys are picked up immediately |
| `/` | `try_files $uri $uri/ /index.html` | SPA fallback for `/tools/*`, `/category/*` deep links |
| `/api/` (commented) | `proxy_pass http://backend:3000`, `proxy_buffering off`, 300 s read timeout | Phase 4; buffering off is required for SSE job progress |

**Nginx gotcha:** a `location` that declares any `add_header` does **not** inherit the server-level
`add_header`s. That's why the security headers are repeated inside `/assets/` and `= /index.html`.
Repeat them in any new location that sets headers.

**Not yet set:** a Content-Security-Policy. The inline theme script in `index.html` would need a
`'sha256-…'` hash (or nonce), so add the CSP together with that hash.

---

## 4. Compose: `deploy/docker-compose.yml`

`tools-gateway` service:

| Setting | Value | Why |
| --- | --- | --- |
| `build` | `context: ..`, `dockerfile: frontend/Dockerfile` | Repo-root context |
| `ports` | `"127.0.0.1:8080:80"` | Loopback only; the tunnel connects locally |
| `volumes` | `./nginx.conf:/etc/nginx/conf.d/default.conf:ro` | Gateway config is infra; edit it and restart without a rebuild |
| `healthcheck` | `wget http://127.0.0.1/healthz` every 30 s | Depends on the mounted config |
| `read_only: true` + `tmpfs` (`/var/cache/nginx`, `/var/run`, `/tmp`) | Immutable container filesystem | nginx needs only these writable paths |
| `security_opt` | `no-new-privileges:true` | Hardening |
| `logging` | json-file, 10 MB × 3 | Bounded disk usage |
| `restart` | `unless-stopped` | Survives reboots |

Phase 4/5 services (`backend`, `redis`, `worker`) are present **commented out**: compose
`profiles`, no `ports:`, `extra_hosts: host.docker.internal:host-gateway` for MySQL, resource
limits, shared `tmp_files:/data/tmp` volume. Enable them only in Phase 4/5 (`04` §5). Protect the
site (or at least `/api/v1/jobs`) with **Cloudflare Access** before exposing heavy workers.

---

## 5. Operating procedures (on the server)

```bash
# First deploy / redeploy after pulling new code
git pull
docker compose -f deploy/docker-compose.yml up -d --build

# Change only nginx.conf (no rebuild needed)
docker compose -f deploy/docker-compose.yml restart tools-gateway

# Logs / status
docker compose -f deploy/docker-compose.yml logs -f tools-gateway
docker compose -f deploy/docker-compose.yml ps        # STATUS should show (healthy)

# Rollback: check out the previous commit and rebuild
git checkout <previous-sha> && docker compose -f deploy/docker-compose.yml up -d --build
```

### Local verification without Docker
```bash
pnpm build
pnpm --filter @utilix/frontend preview    # serves frontend/dist with SPA fallback at http://localhost:4173
```

---

## 6. Deployment verification

1. `docker compose -f deploy/docker-compose.yml ps` → `tools-gateway` is `(healthy)`.
2. `ss -tlnp | grep 8080` → bound to `127.0.0.1:8080` only.
3. `curl -I http://127.0.0.1:8080` → `200 OK`, with `X-Content-Type-Options` present.
4. `curl -s http://127.0.0.1:8080/tools/json-formatter | head -n 5` → returns `index.html` (SPA fallback).
5. `curl -I http://127.0.0.1:8080/assets/does-not-exist.js` → `404` (not HTML).
6. `curl -I http://127.0.0.1:8080/assets/<real-file>.js` → `Cache-Control: public, max-age=31536000, immutable`.
7. `curl -I https://tools.mydomain.dev` → `HTTP/2 200` through the tunnel.
