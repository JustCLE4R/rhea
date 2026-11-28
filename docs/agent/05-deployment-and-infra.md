# 05 — Self-Hosted Deployment & Network Architecture

## 1. Network Topology (aaPanel Docker + Host `systemd` `cloudflared`)

- **Host environment:** Linux home server running **aaPanel** (Docker Compose manager + MySQL 8) and **`cloudflared` on host `systemd`**.
- **Public domain:** `https://tools.mydomain.dev`
- **CRITICAL — Same-Origin Routing Only:**
  - `/` serves the static Vite SPA.
  - `/api/*` proxies internally over Docker bridge `tools_net` to `http://backend:3000` (Phase 4+).
  - **NEVER** create `backend.tools.mydomain.dev` — Cloudflare Free Universal SSL only covers apex + 1 subdomain level (`*.mydomain.dev`).
- **Single Exposed Loopback Port:**
  - ONLY the Nginx gateway container publishes a host port: `"127.0.0.1:8080:80"` (never `0.0.0.0:8080:80`, which bypasses UFW via Docker iptables).
  - In Cloudflare Dashboard -> Networking -> Tunnels -> Routes -> Published Application:
    - Subdomain: `tools` | Domain: `mydomain.dev`
    - Type: `HTTP` | URL: `127.0.0.1:8080` *(explicit IPv4 `127.0.0.1`, not `localhost`)*.
  - `backend`, `worker`, and `redis` publish **ZERO host ports**.

---

## 2. Phase 1 Multi-Stage Frontend Dockerfile (`frontend/Dockerfile`)

The build context is the **repo root** (the frontend depends on `shared/` through the pnpm
workspace; `.dockerignore` excludes `backend/`, `docs/`, etc.). The gateway config
`deploy/nginx.conf` is infrastructure, so it is **not** baked into the image: compose mounts it
read-only (it also gains the `/api/` proxy in Phase 4).

```dockerfile
# Stage 1: build the static SPA (context: repo root)
FROM node:24-alpine AS builder
ENV PNPM_HOME=/pnpm COREPACK_ENABLE_DOWNLOAD_PROMPT=0
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY frontend/package.json ./frontend/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@utilix/frontend..."

COPY shared ./shared
COPY frontend ./frontend
RUN pnpm --filter @utilix/frontend build

# Stage 2: serve the static bundle via lightweight Nginx
FROM nginx:stable-alpine AS runner
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

---

## 3. Nginx Gateway Configuration (`deploy/nginx.conf`)

```nginx
server {
    listen 80;
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    # Keep aligned with chunk size (well below Cloudflare Free 100 MB request cap)
    client_max_body_size 25m;

    # Basic security headers
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # Immutable long-term cache for Vite hashed chunks
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Never cache index.html so users immediately receive new builds
    location = /index.html {
        add_header Cache-Control "no-cache";
    }

    # SPA fallback for TanStack Router routes (/tools/*, /category/*)
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Phase 4+: Uncomment when enabling the 'backend' Docker Compose profile
    # location /api/ {
    #     proxy_pass http://backend:3000;
    #     proxy_http_version 1.1;
    #     proxy_set_header Host $host;
    #     proxy_set_header X-Real-IP $remote_addr;
    #     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    #     proxy_set_header X-Forwarded-Proto $scheme;
    #     proxy_buffering off;       # Mandatory for SSE progress streams
    #     proxy_read_timeout 300s;
    # }
}
```

---

## 4. Phase 1 Docker Compose (`deploy/docker-compose.yml`)

Build ONLY the `tools-gateway` service in Phase 1 (keep Phase 4–5 services documented/commented or behind Compose profiles):

```yaml
services:
  tools-gateway:
    build:
      context: ..
      dockerfile: frontend/Dockerfile
    container_name: tools-gateway
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:80"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf:ro
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1/healthz"]
      interval: 30s
    networks:
      - tools_net
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"

networks:
  tools_net:
    driver: bridge
```

### Phase 4–5 Extension Reference (Do Not Activate in Phase 1)
When enabling Phase 4 (`--profile backend`) and Phase 5 (`--profile worker`):
- Add `backend` (`profiles: ["backend"]`, `extra_hosts: ["host.docker.internal:host-gateway"]`, `cpus: "1.0"`, `memory: 512M`, mounts `tmp_files:/data/tmp`, zero `ports:`).
- Add `redis` (`image: redis:7-alpine`, `profiles: ["worker"]`, zero `ports:`).
- Add `worker` (`profiles: ["worker"]`, `extra_hosts: ["host.docker.internal:host-gateway"]`, `cpus: "2.0"`, `memory: 2G`, mounts `tmp_files:/data/tmp`, zero `ports:`).
- Protect `tools.mydomain.dev` or `/api/v1/jobs` with **Cloudflare Access** (Email OTP / GitHub OAuth) before exposing heavy CPU workers to the internet.

---

## 5. Deployment Verification Commands

1. Confirm port binding is loopback-only: `ss -tlnp | grep 8080` -> `127.0.0.1:8080`
2. Confirm root loads: `curl -I http://127.0.0.1:8080` -> `HTTP/1.1 200 OK`
3. Confirm SPA deep route fallback works: `curl -s http://127.0.0.1:8080/tools/json-formatter | head -n 5` -> returns `index.html`
4. Confirm public HTTPS via Cloudflare Tunnel: `curl -I https://tools.mydomain.dev` -> `HTTP/2 200`
