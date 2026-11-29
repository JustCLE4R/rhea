# 05 — Deployment & Network Architecture

**Source of truth:** the files themselves (`frontend/Dockerfile`, `backend/Dockerfile`,
`deploy/nginx.conf`, `deploy/docker-compose.yml`, `.dockerignore`, `.github/workflows/ci.yml`).
This doc explains *why* they look the way they do and how to operate them. If you change a file,
update the matching section here.

> **Status:** Compose configurations (default + `--profile worker`), CSP script hash, and build
> steps are validated. Run the §6 live container checks on the server on first deploy and record
> the result in `AGENTS.md` §1.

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
- **Same origin only:** `/` = SPA, `/api/*` = backend. **Never** create `backend.tools.yudistira.dev`:
  Cloudflare Free Universal SSL covers only one subdomain level (`*.yudistira.dev`).
- **One loopback port:** only `tools-gateway` publishes `"127.0.0.1:8080:80"`. Never `8080:80` or
  `0.0.0.0:8080:80`, because Docker's iptables rules bypass UFW. `backend`, `worker`, `redis` publish **no** ports.
- **Cloudflare dashboard** → Networking → Tunnels → Routes → Published application:
  subdomain `tools`, domain `yudistira.dev`, type `HTTP`, URL `127.0.0.1:8080` (explicit IPv4, not `localhost`).

---

## 2. Image builds: `frontend/Dockerfile` & `backend/Dockerfile`

- **Build context = repo root** (both `frontend/` and `backend/` depend on `shared/` via the workspace).
- **`frontend/Dockerfile` (`tools-gateway`):**
  - **Stage 1 (`node:24-alpine`):** `corepack enable` → copy root manifests + `shared/package.json` +
    `frontend/package.json` → `pnpm install --frozen-lockfile --filter "@utilix/frontend..."` (BuildKit
    cache mount `/pnpm/store`) → copy `shared/` and `frontend/` → `pnpm --filter @utilix/frontend build`.
  - **Stage 2 (`nginx:stable-alpine`):** copies only `frontend/dist`. **No nginx config is baked in**:
    compose mounts `deploy/nginx.conf` read-only.
- **`backend/Dockerfile` (`tools-backend`):**
  - **Stage 1 (`builder` — `node:24-alpine`):** installs `@utilix/backend...` workspace deps and runs
    `pnpm --filter @utilix/backend build` (`esbuild` bundles `@utilix/shared` inline into `dist/server.js`).
  - **Stage 2 (`prod-deps` — `node:24-alpine`):** runs `pnpm install --prod --frozen-lockfile --filter "@utilix/backend..."`
    using the cached `/pnpm/store` mount so devDependencies (`vitest`, `tsx`, `esbuild`) never enter runtime.
  - **Stage 3 (`runner` — `node:24-alpine`):** non-root `USER node`, pre-creates `/data/tmp` owned by
    `node:node`, defaults `HOST=0.0.0.0` / `PORT=3000`, and runs `node dist/server.js`.
- `.dockerignore` (root) excludes `node_modules`, `dist`, `.git`, `.github`, `.vscode`, `.cursor`,
  `.gemini`, `docs`, `deploy`, and all `.env` / `.env.*` files.

---

## 3. Gateway config: `deploy/nginx.conf`

| Location | Behaviour | Why |
| --- | --- | --- |
| `server` level | `server_tokens off`, `resolver 127.0.0.11 valid=10s ipv6=off`, `client_max_body_size 25m`, gzip (including `text/javascript` for `.mjs`/`.js` & `application/wasm`), security headers + `Content-Security-Policy` | Baseline hardening + dynamic Docker DNS + `.mjs` worker compression |
| `= /healthz` | `return 200 "ok"`, no access log | Compose healthcheck |
| `/assets/` | `try_files $uri =404`, `Cache-Control: public, max-age=31536000, immutable` | Vite assets are content-hashed. A missing chunk must 404, **not** fall back to HTML |
| `= /index.html` | `Cache-Control: no-cache` | New deploys are picked up immediately |
| `/api/` | `set $backend_upstream http://backend:3000; proxy_pass $backend_upstream;`, `proxy_buffering off`, 300 s read timeout | Same-origin API over `tools_net`; variable forces runtime DNS resolution via `127.0.0.11` |
| `/` | `try_files $uri $uri/ /index.html` | SPA fallback for `/tools/*`, `/category/*` deep links |

**Nginx gotcha:** a `location` that declares any `add_header` does **not** inherit the server-level
`add_header`s. That's why the security headers (including `Content-Security-Policy`) are repeated
inside `/assets/` and `= /index.html`, while `/` and `/api/` inherit them automatically.

**Content-Security-Policy:** pins `'sha256-7YgFRz8iddKjPXyS74wL1M3+wHbSWaCb0iXrg965xhU='` for the
Zero-FOUC inline theme script in `frontend/index.html`. Recompute the hash (command in `deploy/nginx.conf`
header comment) whenever any character inside that `<script>` tag changes.

---

## 4. Compose: `deploy/docker-compose.yml`

Default services (`docker compose -f deploy/docker-compose.yml up -d --build`):
- **`tools-gateway`:** `127.0.0.1:8080:80` (loopback only), `depends_on: backend (service_healthy)`,
  `read_only: true` + `tmpfs`, `no-new-privileges:true`, bounded logs (`10m` × `3`).
- **`backend`:** zero host `ports:`, optional `../backend/.env` (`required: false`) + explicit
  `HOST=0.0.0.0` / `PORT=3000` on `tools_net`, `extra_hosts: ["host.docker.internal:host-gateway"]`
  for aaPanel MySQL 8 (`tools_db`), `cpus: "1.0"`, `mem_limit: 512m`, `tmp_files:/data/tmp`,
  healthcheck `GET http://127.0.0.1:3000/api/v1/health`, `read_only: true` + `tmpfs: ["/tmp"]`.

Phase 5 opt-in services (`--profile worker`):
- **`redis` (`redis:7-alpine`)** and **`worker` (`node dist/worker.js`, `cpus: "2.0"`, `mem_limit: 2g`)**
  stay stopped on default deploys and publish zero host ports. Protect `/api/v1/jobs` with
  **Cloudflare Access** before enabling heavy workers in Phase 5.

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

1. `docker compose -f deploy/docker-compose.yml ps` → `tools-gateway` and `tools-backend` are `(healthy)`.
2. `ss -tlnp | grep -E '8080|3000'` → `127.0.0.1:8080` only (port `3000` is **not** bound on host).
3. `curl -I http://127.0.0.1:8080` → `200 OK`, with `X-Content-Type-Options` and `Content-Security-Policy` present.
4. `curl -s http://127.0.0.1:8080/api/v1/health` → `200 OK` JSON `{"status":"ok","service":"@utilix/backend",...}`.
5. `curl -s http://127.0.0.1:8080/api/v1/hello?name=Utilix` → `200 OK` JSON greeting.
6. `curl -s http://127.0.0.1:8080/tools/json-formatter | head -n 5` → returns `index.html` (SPA fallback).
7. `curl -I http://127.0.0.1:8080/assets/does-not-exist.js` → `404` (not HTML).
8. `curl -I http://127.0.0.1:8080/assets/<real-file>.js` → `Cache-Control: public, max-age=31536000, immutable`.
9. `curl -I https://tools.yudistira.dev` → `HTTP/2 200` through the tunnel.
