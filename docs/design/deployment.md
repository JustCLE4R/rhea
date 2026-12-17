# Deployment & Network Architecture

> **Related:** [backend-and-database.md](backend-and-database.md) · [media-downloader.md](media-downloader.md) · [security-and-privacy.md](security-and-privacy.md) · [troubleshooting.md](troubleshooting.md). Index: [README.md](README.md).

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
                                                   │  http://127.0.0.1:2222
                                                   ▼
                                    tools-gateway (nginx, Docker, 0.0.0.0:2222 → :80)
                                       ├── /            → static SPA (frontend/dist baked into image)
                                       ├── /healthz     → 200 "ok"
                                       ├── /sandbox/*   → static sandbox pages, each with its own CSP (D28)
                                       ├── /api/*       → http://backend:3000   (over tools_net)
                                       └── /s/*         → http://backend:3000   (URL Shortener public redirects, D33)

        backend (Fastify, no host ports) ──► aaPanel MySQL `tools_db` via host.docker.internal
        --profile worker: redis + worker (yt-dlp/ffmpeg/Deno, outbound only through its SSRF egress proxy)
                          + browser (headless Chromium for link screenshots, Batch 4.9) on the internal-only `browser_net`:

   tools_net (internet via bridge)        browser_net (internal: true, 10.89.250.0/24, no internet, no gateway)
   backend  redis  worker ───────────────── worker (10.89.250.10: egress proxy :3128) ◄── browser (10.89.250.20: agent :3001)
```

- **Host:** Linux home server with **aaPanel** (manages Docker Compose and MySQL 8) and
  **`cloudflared` as a systemd service**.
- **Same origin only:** `/` = SPA, `/api/*` = backend. **Never** create `backend.tools.yudistira.dev`:
  Cloudflare Free Universal SSL covers only one subdomain level (`*.yudistira.dev`).
- **Single published port:** only `tools-gateway` publishes `"0.0.0.0:2222:80"`. `backend`, `worker`, `redis`, `browser` publish **no** ports.
  Note: Docker's iptables rules bypass UFW for `0.0.0.0` bindings, so firewall/network-level controls should restrict port `2222` if it should not be directly reachable outside the LAN/tunnel.
- **Cloudflare dashboard** → Networking → Tunnels → Routes → Published application:
  subdomain `tools`, domain `yudistira.dev`, type `HTTP`, URL `127.0.0.1:2222` (explicit IPv4, not `localhost`).

---

## 2. Image builds: `frontend/Dockerfile` & `backend/Dockerfile`

- **Build context = repo root** (both `frontend/` and `backend/` depend on `shared/` via the workspace).
- **`frontend/Dockerfile` (`tools-gateway`):**
  - **Stage 1 (`node:24-alpine`):** `corepack enable` → copy root manifests + `shared/package.json` +
    `frontend/package.json` → `pnpm install --frozen-lockfile --filter "@rhea/frontend..."` (BuildKit
    cache mount `/pnpm/store`) → copy `shared/` and `frontend/` → `pnpm --filter @rhea/frontend build`.
  - **Stage 2 (`nginx:stable-alpine`):** copies only `frontend/dist`. **No nginx config is baked in**:
    compose mounts `deploy/nginx.conf` read-only.
- **`backend/Dockerfile`** (one file, several targets; Compose picks the target):
  - **`builder` (`node:24-alpine`):** installs `@rhea/backend...` workspace deps and runs
    `pnpm --filter @rhea/backend build` (`esbuild` bundles `@rhea/shared` inline into `dist/server.js` and `dist/worker.js`).
  - **`prod-deps` (`node:24-alpine`):** runs `pnpm install --prod --frozen-lockfile --filter "@rhea/backend..."`
    using the cached `/pnpm/store` mount so devDependencies (`vitest`, `tsx`, `esbuild`) never enter runtime.
  - **`migrate` (from `builder`, non-root):** `prisma migrate deploy`, skipped when `DATABASE_URL` is unset (the `migrate` service).
  - **`runner` (`node:24-alpine`, image `tools-backend`):** non-root `USER node`, pre-creates `/data/tmp` owned by
    `node:node`, defaults `HOST=0.0.0.0` / `PORT=3000`, and runs `node dist/server.js`.
  - **`media-tools` (`node:24-trixie-slim`)** with the pinned yt-dlp, ffmpeg and the Deno binary (from `deno-bin`), the base of:
    **`worker`** (image `tools-worker`, `node dist/worker.js`) and **`worker-dev`** (`tsx watch`, used only by the dev stack, D32).
- `.dockerignore` (root) excludes `node_modules`, `dist`, `coverage`, `*.tsbuildinfo`, logs, `.git`, `.github`,
  `.vscode`, `.cursor`, `.gemini`, `.agents`, `.claude`, `docs`, `deploy`, `backend/src/generated`, and all
  `.env` / `.env.*` files.

---

## 3. Gateway config: `deploy/nginx.conf`

| Location | Behaviour | Why |
| --- | --- | --- |
| `server` level | `server_tokens off`, **`include /etc/nginx/mime.types` + `types { text/javascript mjs; }`** (the stock map has no `mjs`, so pdf.js's module worker `assets/pdf.worker.min-*.mjs` was `application/octet-stream` and refused under `nosniff`; a `types {}` block replaces the whole map, hence the `include`; Batch 4.4.5), `resolver 127.0.0.11 valid=10s ipv6=off`, `client_max_body_size 25m`, gzip (including `text/javascript` for `.mjs`/`.js` & `application/wasm`), security headers + `Content-Security-Policy`, `real_ip_header CF-Connecting-IP` trusted only from `127.0.0.1` and `172.16.0.0/12` (D26) | Baseline hardening + dynamic Docker DNS + `.mjs` worker compression + the real visitor IP for rate limits |
| `= /healthz` | `return 200 "ok"`, no access log | Compose healthcheck |
| `/assets/` | `try_files $uri =404`; ONE `Cache-Control` from `map $status $hashed_asset_cache_control`: `public, max-age=31536000, immutable` for 200/206/304, **`no-store` for everything else (404 included)**; security headers repeated | Vite assets are content-hashed. A missing chunk must 404, **not** fall back to HTML, and a 404 must never be cached (a half-finished deploy would otherwise leave a year-long 404 in browsers or Cloudflare; Batch 4.4.6, D46) |
| `= /index.html` | `Cache-Control: no-cache` | New deploys are picked up immediately |
| `= /sandbox/js-runner.html` · `= /sandbox/http-client.html` · `/sandbox/` | `try_files $uri =404`, `no-cache`, each page with its **own narrow CSP** (js-runner: no network; http-client: `connect-src http: https:`) | Code execution and cross-origin requests stay out of the app's origin policy (D28, §8 "Sandbox pages") |
| `/api/` | `set $backend_upstream http://backend:3000; proxy_pass $backend_upstream;`, `X-Forwarded-For` overwritten (never appended), `proxy_buffering off`, 300 s read timeout | Same-origin API over `tools_net`; variable forces runtime DNS resolution via `127.0.0.11` |
| `/s/` | Proxied to the backend, 15 s read timeout; security headers repeated **without** a second CSP or `Referrer-Policy` (the backend sends those) | URL Shortener public redirects and its themed 404/410 page (D33, §9) |
| `/ocr/` | `try_files $uri =404`, the same single `Cache-Control` map as `/assets/` (immutable for found files, `no-store` for a 404; no `expires`, so no second header); security headers repeated, own CSP: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' data: blob:; worker-src 'self'` | tesseract.js worker, WASM core and `eng`/`ind` data under `/ocr/<id>/`, where `<id>` hashes the package versions (`frontend/vite.config.ts`), so a year of caching is safe across upgrades. Only this path may run WASM (D36, D37) |
| `/` | `try_files $uri $uri/ /index.html` | SPA fallback for `/tools/*`, `/category/*` deep links |

**Nginx gotcha:** a `location` that declares any `add_header` does **not** inherit the server-level
`add_header`s. That's why the security headers are repeated inside `/assets/`, `= /index.html`, the
`/sandbox/*` locations, `/s/` and `/ocr/`, while `/` and `/api/` inherit them automatically.

**Content-Security-Policy:** pins `'sha256-7YgFRz8iddKjPXyS74wL1M3+wHbSWaCb0iXrg965xhU='` for the
Zero-FOUC inline theme script in `frontend/index.html`. Recompute the hash (command in `deploy/nginx.conf`
header comment) whenever any character inside that `<script>` tag changes.

---

## 4. Compose: `deploy/docker-compose.yml`

Default services (`docker compose -f deploy/docker-compose.yml up -d --build`):
- **`migrate`** (`backend/Dockerfile` target `migrate`, image `tools-migrate`): runs once per deploy,
  runs `prisma migrate deploy` against `tools_db`, then exits; without `DATABASE_URL` in `../backend/.env` it skips cleanly, so a first deploy still starts.
- **`tools-gateway`:** `0.0.0.0:2222:80`, `depends_on: backend (service_healthy)`,
  `read_only: true` + `tmpfs`, `no-new-privileges:true`, bounded logs (`10m` × `3`).
- **`backend`:** `depends_on: migrate (service_completed_successfully)`, zero host `ports:`, optional
  `../backend/.env` (`required: false`) + explicit `NODE_ENV=production`, `HOST=0.0.0.0` / `PORT=3000`,
  `REDIS_URL=redis://redis:6379` and `MEDIA_DOWNLOADER_STORAGE_PATH=/data/tmp/media-downloader` on
  `tools_net`, `extra_hosts: ["host.docker.internal:host-gateway"]` for aaPanel MySQL 8 (`tools_db`),
  `cpus: "1.0"`, `mem_limit: 512m`, `tmp_files:/data/tmp`, healthcheck `GET http://127.0.0.1:3000/api/v1/health`,
  `read_only: true` + `tmpfs: ["/tmp"]`. Media Downloader and URL Shortener stay **off** until their
  `*_ENABLED` flags are set.

Opt-in services (`--profile worker`, used by the Media Downloader today; Phase 5 adds more queues):
- **`redis` (`redis:7-alpine`)** and **`worker`** (target `worker`, `node dist/worker.js`, `init: true`,
  `stop_grace_period: 30s`, `cpus: "2.0"`, `mem_limit: 2g`) stay stopped on default deploys and publish
  zero host ports. Protect `/api/v1/media-downloader/*` with **Cloudflare Access** before enabling it (§8, Batch 4.5).
- **`browser`** (target `browser`, image `tools-browser`, Batch 4.9, D55/D56): headless Chromium that takes the short-link screenshots (§9).
  It runs untrusted pages, so it is the most restricted container in the stack: Debian's `chromium` plus one pinned `playwright-core` and the
  bundled agent, **nothing else** (no repo code, no Prisma, no `.env`: it has **no `env_file`** and receives only `BROWSER_CONTROL_SECRET`,
  `BROWSER_PROXY_URL` and `BROWSER_NO_SANDBOX`); non-root (`node`, uid 1000), `read_only: true` + `tmpfs /tmp`, `cap_drop: ALL`,
  `no-new-privileges`, a seccomp profile (`deploy/browser-seccomp.json`: Docker's default plus `clone`, `unshare`, `setns` and `chroot`, so Chromium's
  own sandbox runs without `SYS_ADMIN`), `cpus: "1.0"`, `mem_limit: 1g`, `pids_limit: 256`, `shm_size: 256m`. **Network:** only `browser_net`
  (`internal: true`, subnet `10.89.250.0/24`, shared with the worker and nothing else): not `tools_net`, no `extra_hosts`, no ports. Its only way out is
  the worker's SSRF egress proxy at `10.89.250.10:3128` (public addresses only, D23); the worker also reaches the browser's agent at `browser:3001`.
  Only the worker can drive it: the agent needs a bearer secret (`SCREENSHOT_BROWSER_SECRET`, at least 32 characters, set in `deploy/.env` or the shell
  that runs Compose; the same value goes to the worker and the browser container, never to `backend`). Check it: `deploy/check-browser-isolation.sh` (§9).

---

## 5. Operating procedures (on the server)

> By hand. Once Continuous deployment (§10) is set up, a push to `main` does this for you, with checks and rollback.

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
pnpm --filter @rhea/frontend preview    # serves frontend/dist with SPA fallback at http://localhost:4173
```

---

## 6. Deployment verification

1. `docker compose -f deploy/docker-compose.yml ps` → `tools-gateway` and `tools-backend` are `(healthy)`.
2. `ss -tlnp | grep -E '2222|3000'` → `0.0.0.0:2222` only (port `3000` is **not** bound on host).
3. `curl -I http://127.0.0.1:2222` → `200 OK`, with `X-Content-Type-Options` and `Content-Security-Policy` present.
4. `curl -s http://127.0.0.1:2222/api/v1/health` → `200 OK` JSON `{"status":"ok","service":"@rhea/backend",...}`.
5. `curl -s http://127.0.0.1:2222/api/v1/hello?name=Rhea` → `200 OK` JSON greeting.
6. `curl -s http://127.0.0.1:2222/tools/json-formatter | head -n 5` → returns `index.html` (SPA fallback).
7. `curl -I http://127.0.0.1:2222/assets/does-not-exist.js` → `404` (not HTML) **with `Cache-Control: no-store`**. The same for `/ocr/<id>/does-not-exist.js`. A 404 that carries a year-long `max-age` would outlive a half-finished deploy.
8. `curl -I http://127.0.0.1:2222/assets/<real-file>.js` → **exactly one** `Cache-Control: public, max-age=31536000, immutable` line (count them: `curl -sI … | grep -ic '^cache-control'` is `1`). The same for `/ocr/<id>/worker.min.js`.
9. `curl -I http://127.0.0.1:2222/assets/pdf.worker.min-<hash>.mjs` → `200` with `Content-Type: text/javascript` (the hashed name: `docker compose -f deploy/docker-compose.yml exec -T tools-gateway sh -c 'ls /usr/share/nginx/html/assets' | grep worker`). If it says `application/octet-stream`, every PDF tool and OCR of PDFs is broken in the browser although `pnpm dev` works. Also open `/tools/pdf-to-image` with a PDF: previews appear, no "Failed to load module script" in the console.
10. `curl -I https://tools.yudistira.dev` → `HTTP/2 200` through the tunnel.

---

## 8. Media Downloader (`--profile worker`)

Reference: `media-downloader.md`. Images: `backend/Dockerfile` targets `runner` (API), `worker`
(yt-dlp + ffmpeg + Deno, Debian slim), `migrate` (one-shot `prisma migrate deploy`), and `browser` (isolated headless Chromium for
short-link screenshots, §4 and §9). `--profile worker` starts the browser too; it idles until `URL_SHORTENER_SCREENSHOTS_ENABLED=true`
and `SCREENSHOT_BROWSER_SECRET` is set (without a secret its agent refuses to start working and the worker keeps screenshots off).

### First-time setup on the server
1. **aaPanel → Databases → Add DB:** `tools_db`, user `tools_user`, strong password, permission
   **Specified IP `172.%`**. Firewall: TCP 3306 only from `172.16.0.0/12` (`backend-and-database.md` §2). Never touch `minecraft`.
2. **`backend/.env`** (git-ignored, see `backend/.env.example`):
   ```env
   DATABASE_URL="mysql://tools_user:<password>@host.docker.internal:3306/tools_db"
   MEDIA_DOWNLOADER_ENABLED=true
   ```
   `REDIS_URL`, storage and binary paths are set by Compose / the worker image.
3. **Cloudflare Access:** protect `tools.yudistira.dev/api/v1/media-downloader/*` (and the future tool
   page) with an Access application before enabling (`security-and-privacy.md` §9).
4. Deploy (the `migrate` container applies the schema, then exits 0):
   ```bash
   git pull && docker compose -f deploy/docker-compose.yml --profile worker up -d --build
   docker compose -f deploy/docker-compose.yml logs migrate          # "All migrations have been successfully applied"
   docker compose -f deploy/docker-compose.yml logs worker | head    # "media worker engine status" with versions
   ```

### Smoke check (end-to-end through the gateway)
```bash
B=http://127.0.0.1:2222/api/v1/media-downloader
curl -s $B/health | jq                                    # status "ok", ytDlpVersion, ffmpegAvailable, jsRuntime
curl -s -X POST $B/inspect -H 'content-type: application/json' \
  -d '{"url":"https://www.youtube.com/watch?v=jNQXAC9IVRw"}' | jq '{mediaId, title, options: [.options[] | {formatId,label}]}'
curl -s -X POST $B/jobs -H 'content-type: application/json' -d '{"kind":"audio","mediaId":"<id>","formatId":"<audio formatId>"}'
curl -s $B/jobs/<jobId> -H 'x-job-token: <token>' | jq '.status,.progress'
curl -s -o /tmp/out -D - "$B/jobs/<jobId>/file?token=<token>" | head -n 8
# SSRF must be refused:
curl -s -X POST $B/inspect -H 'content-type: application/json' -d '{"url":"http://169.254.169.254/"}' | jq .code   # PRIVATE_URL_NOT_ALLOWED
```

### Operations
- **Update yt-dlp:** bump `ARG YTDLP_VERSION` in `backend/Dockerfile` → `docker compose … --profile worker up -d --build worker` → smoke check.
- **Routes (Batch 4.8, D52):** `/s/<code>` preview page (counts a preview), `/s/<code>/go` 302 (counts a Continue), `/s/<code>/image` same-origin preview image. All sit under the existing `location /s/` prefix, so nginx needs no change. A cold preview fetch is capped at about 11 s (page 7 s + image 4 s), under the 15 s `proxy_read_timeout`.
- **Disable quickly:** `MEDIA_DOWNLOADER_ENABLED=false` in `backend/.env` → `docker compose … up -d backend worker`.
- **Storage:** files live in the `tmp_files` volume under `media-downloader/jobs/`; maintenance expires
  them after `MEDIA_DOWNLOADER_FILE_TTL_MINUTES` and logs `media maintenance finished` with usage/free bytes.
- **Logs worth alerting on:** `yt-dlp run failed` bursts (platform change → update yt-dlp), `egress blocked`
  (SSRF attempts), `recovered stale download job` (worker crashes), `refusing download: storage limit`.
- **Optional egress firewall (defence in depth)** on the host, keeping MySQL reachable:
  ```bash
  # Drop traffic from Docker networks to private ranges, except the host's MySQL.
  iptables -I DOCKER-USER -s 172.16.0.0/12 -d 10.0.0.0/8 -j DROP
  iptables -I DOCKER-USER -s 172.16.0.0/12 -d 192.168.0.0/16 -j DROP
  iptables -I DOCKER-USER -s 172.16.0.0/12 -d 169.254.0.0/16 -j DROP
  ```
  Test carefully: host-specific, and it does not cover `172.16.0.0/12` itself (Docker's own range).

### Sandbox pages (`/sandbox/*`, D28)
`deploy/nginx.conf` serves `frontend/public/sandbox/` with dedicated locations: `= /sandbox/js-runner.html`
(CSP `connect-src 'none'`, blob: workers, no eval), `= /sandbox/http-client.html` (CSP `connect-src http: https:`), and
`/sandbox/` for their scripts (`try_files $uri =404`, never the SPA fallback). They are only ever framed with
`sandbox="allow-scripts"`. When changing them, keep the app CSP untouched and re-test the JavaScript Playground and the
API Request Builder in a real browser (jsdom cannot exercise CSP or opaque-origin frames).

### Run the whole stack locally with hot reload (Docker Desktop)
`deploy/docker-compose.dev.yml` (project `tools-dev`, D32) is **development only**. It runs:
- `frontend`: Vite dev server, HMR, published on `127.0.0.1:5173`. `VITE_API_PROXY_TARGET=http://backend:3000`.
- `backend`: `prisma migrate deploy` + `generate`, then `tsx watch src/server.ts`.
- `worker`: `backend/Dockerfile` target `worker-dev`, i.e. the `media-tools` stage plus `tsx watch src/worker.ts`.
- `mysql:8.4` and `redis:7`: throwaway, dummy credentials, no host ports.

Images: `deploy/dev.Dockerfile` (whole-workspace `pnpm install`, root user) and `worker-dev`. Nothing is bind-mounted.
Compose Watch syncs `frontend/`, `shared/src`, `backend/src` into the containers; `backend/prisma` uses
`sync+restart`; `package.json` / lockfile / `backend/Dockerfile` trigger a rebuild. There is no Nginx gateway,
so CSP and `/sandbox/*` headers are not applied in dev; verify those with the production file.
```bash
# Git Bash / UCRT64 (the user's main shell). `pwd -W` avoids the buildx "--allow=fs.read" error (troubleshooting.md #24b).
# PowerShell: function dcd { docker compose -f deploy/docker-compose.dev.yml @args }
dcd() { (cd "$(pwd -W 2>/dev/null || pwd)" && docker compose -f deploy/docker-compose.dev.yml "$@"); }
dcd up --build --watch     # start + sync edits (Ctrl+C stops); or: dcd up -d --build && dcd watch --no-up
dcd ps                     # mysql/redis/backend healthy; only frontend publishes 127.0.0.1:5173
dcd logs -f backend worker
dcd down                   # stop (add -v to wipe MySQL data + downloaded files)
```
Open http://localhost:5173 (stop any host `pnpm dev` first, same port). Verified 2026-12-02: API, `/api` proxy,
`/sandbox/*` pages, worker engines (yt-dlp/ffmpeg/Deno), and watch sync → Vite/tsx reload for frontend, backend and shared.

## 9. URL Shortener (`/api/v1/url-shortener/*` + public `/s/<code>`, D33)

Links live in `short_links` (`tools_db`); the one-shot `migrate` container applies
`20261202000000_url_shortener` and (Batch 4.8) the additive `20261217000000_short_link_preview_count` (adds `previewCount`; rollback-safe, D41). Off by default. Needs `DATABASE_URL`; `REDIS_URL` (set by Compose) is
optional and shares rate-limit counters. No worker or `--profile` needed.

### First-time setup on the server
1. **Cloudflare Access first.** Create an Access application for
   `tools.yudistira.dev/api/v1/url-shortener/*` (creation, stats, delete). **Do not** protect `/s/*`:
   redirects must stay public. The tool page itself stays public; when a request is blocked by Access it
   shows a "Sign in (new tab)" button that opens `/api/v1/url-shortener/health`, which triggers the
   Access login and sets the cookie for later API calls.
2. **`backend/.env`:** `URL_SHORTENER_ENABLED=true` (+ the existing `DATABASE_URL`). Optional:
   `URL_SHORTENER_SITE_HOSTS` (default `tools.yudistira.dev`; the request `Host` is always added),
   `URL_SHORTENER_RATE_LIMIT_CREATE` / `_MANAGE` / `_REDIRECT` / `_WINDOW_SECONDS` (10 / 30 / 120 per 60 s per IP; each of `/s/<code>`, `/go` and `/image` has its own bucket).
   `URL_SHORTENER_PREVIEW_FETCH` (default `true`): `false` stops every outbound request to destinations (previews then show the address and a "couldn't check" note; the private-address guard still runs). Use it as the kill switch if the fetch is abused.
3. `git pull && docker compose -f deploy/docker-compose.yml up -d --build` (rebuilds the gateway for the
   new `location /s/`, runs `migrate`, restarts `backend`).

### Smoke check
```bash
B=http://127.0.0.1:2222/api/v1/url-shortener   # from the server (bypasses Access, which sits at Cloudflare)
curl -s $B/health                                                           # {"status":"ok",...}
curl -s -X POST $B/links -H 'host: tools.yudistira.dev' -H 'content-type: application/json' \
  -d '{"url":"https://example.com/","expiresIn":"1h"}'                      # 201 {code, shortPath, ownerToken, ...}
curl -si http://127.0.0.1:2222/s/<code> | grep -iE '^HTTP|^content-security|^referrer-policy|^cache-control|^x-robots'
#   200 (the preview page, for every client), exactly one CSP with img-src 'self', referrer-policy: no-referrer, cache-control: no-store
curl -sI http://127.0.0.1:2222/s/<code>/go | grep -iE '^HTTP|^location|^referrer-policy|^cache-control'
#   302, location: https://example.com/, referrer-policy: no-referrer, cache-control: no-store (counts a Continue)
curl -sI http://127.0.0.1:2222/s/<code>/image | grep -iE '^HTTP|^content-type|^cache-control'
#   200 image/png|jpeg|webp|gif + cache-control: private, max-age=3600 when the page has an image, else 404
curl -s -X POST $B/links -H 'content-type: application/json' -d '{"url":"javascript:alert(1)"}' | jq .code   # INVALID_URL
curl -s -X POST $B/links -H 'content-type: application/json' -d '{"url":"http://10.0.0.1/"}' | jq .code      # PRIVATE_URL_NOT_ALLOWED
curl -s -X DELETE $B/links/<code> -H 'x-owner-token: <ownerToken>'          # {"code":"…","deleted":true}; /s/<code> → 404
curl -s -H 'accept: text/html' -D - http://127.0.0.1:2222/s/<code> | grep -iE '^HTTP|^content-type|^content-security'
#   404, text/html (themed page), exactly ONE content-security-policy header (from the backend)
```

### Screenshots of destinations (`--profile worker`, Batch 4.9, D55/D56)

The preview page can show a screenshot of the destination taken by the isolated browser (§4). **Off by default**; nothing new runs without `--profile worker`.

1. `deploy/.env` (next to the Compose file; Compose reads it): `SCREENSHOT_BROWSER_SECRET=<openssl rand -hex 32>`. Never put it in `backend/.env`, and never into the `backend` service.
2. `backend/.env`: `URL_SHORTENER_SCREENSHOTS_ENABLED=true` (needs `URL_SHORTENER_ENABLED=true`, `REDIS_URL` and the preview fetch, `URL_SHORTENER_PREVIEW_FETCH=true`). Optional: `URL_SHORTENER_SCREENSHOT_HOURLY_CAP` (60), `_REFRESH_MINUTES` (60), `_QUEUE_MAX` (20).
3. `docker compose -f deploy/docker-compose.yml --profile worker up -d --build`.

How it behaves: a screenshot is queued (BullMQ `link-screenshot`, concurrency 1, one job per destination URL) when a link is created and when a visit finds none or one older than the refresh age; visitors see the previous one meanwhile. Results live in Redis (`shot:*`; 7 days, 15 minutes for a failure marker), at most 400 KB of WebP each. Blocked, download and non-HTML destinations are never queued. With the flag off, or Redis, the worker or the browser down, `/s/<code>` is exactly the Batch 4.8 page with no error.

`GET /s/<code>/screenshot` → `200 image/webp` (`Cache-Control: private, max-age=300`, `nosniff`) or `404`; same rate limit, 404/410 rules and `/s/` headers as the other routes. No nginx change (`location /s/` is a prefix).

```bash
# Smoke check, from the server (after the flag is on and a link to a normal page exists)
docker compose -f deploy/docker-compose.yml --profile worker ps              # tools-browser (healthy), tools-worker, tools-redis
docker logs tools-worker 2>&1 | grep 'screenshot'                             # "screenshot worker started", then "screenshot stored"
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' http://127.0.0.1:2222/s/<code>/screenshot   # 200 image/webp (404 until the first one is taken)
deploy/check-browser-isolation.sh                                              # every check PASS; exit code 0
```

**Isolation check** (`deploy/check-browser-isolation.sh`, design §3/§7): runs inside the browser container and proves Redis, MySQL, the backend and the gateway are unreachable by name and by IP, the host, the docker gateways and the internet are unreachable directly, only the egress proxy answers (and refuses `127.0.0.1`, `169.254.169.254`, `host.docker.internal`, `redis`, …), no `.env` exists, no database or app variables are set, the filesystem is read-only, it is not root, and it has no capabilities. For the dev stack: `BROWSER=tools-dev-browser-1 REDIS=tools-dev-redis-1 BACKEND=tools-dev-backend-1 MYSQL=tools-dev-mysql-1 GATEWAY= deploy/check-browser-isolation.sh`.

**Containment test against a real browser** (dev stack; Linux fixture on `127.0.0.2`, never the internet): `backend/src/modules/url-shortener/screenshot/browser-integration.test.ts` documents the two `docker exec` commands (a second agent on port 3002 with its own proxy port, then vitest in the worker container). It proves a page's requests to `127.0.0.1`, `169.254.169.254` and `host.docker.internal` are refused by the proxy, a download, a pop-up and WebRTC are refused, a never-ending page is killed at the job limit and a challenge page is stored as `challenge`.

**Chromium's sandbox:** on (`BROWSER_NO_SANDBOX=false`); the custom seccomp profile is what allows it without `SYS_ADMIN`. If a host kernel refuses unprivileged user namespaces (Ubuntu 24.04 with `kernel.apparmor_restrict_unprivileged_userns=1`, hardened kernels), the browser container fails to launch Chromium and every screenshot fails with reason `browser`; the fix is `BROWSER_NO_SANDBOX=true` in `deploy/.env`, which leaves the other isolation rows as the containment. Record that on the server (D56).

**Kill switch:** `URL_SHORTENER_SCREENSHOTS_ENABLED=false` → `docker compose … up -d backend worker`; or stop the browser with `docker compose … stop browser` (pages fall back at once).

### Operations
- **Revoke an abusive link** (no owner token needed): `DELETE FROM short_links WHERE code = '<code>';` as
  `tools_user` on `tools_db` (never the `minecraft` DB). Redirects are `no-store`, so it stops at once.
- **Disable quickly:** `URL_SHORTENER_ENABLED=false` → `docker compose … up -d backend`. `/s/*` then answers 503.
- Expired links stay in the table (owners can still see stats; `/s/` answers 410). Purging old rows is a follow-up.


---

## 10. Continuous deployment (D41, Batch P.5)

Push to `main`; when `ci` is green, the server deploys that commit by itself, checks the site and puts the last good commit back if a check fails. Design: [`docs/plans/batch-p.5-design.md`](../plans/batch-p.5-design.md).

### How it works
```text
push to main -> ci.yml (GitHub-hosted) -- success --> deploy.yml (workflow_run, or workflow_dispatch)
   runs-on [self-hosted, rhea-deploy], environment production, queued (never cancelled)
   -> runner-guard.sh (job-started hook, root-owned) refuses any job that is not deploy.yml@main
   -> /opt/rhea: git fetch, the sha must be on origin/main, run deploy/deploy.sh <sha> (taken from that commit)
        checkout --detach -> docker compose up -d --build -> every service healthy (180 s) -> post-deploy checks
        pass: record the sha in /var/lib/rhea-deploy/last-good, prune dangling images
        fail: print the failing check and log tail, check out last-good, rebuild, re-check, exit 1
```
- **Post-deploy checks** (`127.0.0.1:2222`): `/healthz` 200; `/` 200 with a CSP that has no `wasm-unsafe-eval`; `/api/v1/health` `"status":"ok"`; `/tools/json-formatter` is `index.html`; `/assets/does-not-exist.js` is 404; an `/ocr/<id>/` file has its own CSP with `'wasm-unsafe-eval'` (D36).
- **Only the tip of `main` deploys automatically.** If an older commit's CI finishes after a newer commit is pushed, its deploy is skipped (the summary says so) and the newer commit deploys itself. A manual run may deploy any commit of `main`.
- **`deploy.sh` comes from the commit being deployed**, read with `git show <sha>:deploy/deploy.sh`, so a new check ships with the code it checks. If that script is itself broken the run fails before any container changes; fix it with a new commit, or run an older sha by hand.
- **A rollback does not undo migrations.** There is no backup (D41); every migration must work with the release before it (`backend-and-database.md` §2 rule 4).
- **Accepted risk (D41):** `rhea-deploy` is in the `docker` group, which is root-equivalent. The guards keep untrusted code off the runner: only `deploy.yml` uses the label, its condition accepts a successful *push* run of `ci` on `main` from this repository (or a manual run on `main`), the hook refuses everything else on the machine itself, the `production` environment only accepts `main`, fork pull requests need approval, `deploy.yml` has no third-party actions, no secrets and `permissions: {}`, and `deploy.sh` deploys only commits of `origin/main` and refuses a modified tree.

### Group B: one-time server setup (the owner)
Run as root (or with `sudo`) on the server unless noted. Replace nothing except where marked.

**1. User and deploy directory.** If the stack already runs from another clone, stop it first (`docker compose -f deploy/docker-compose.yml down` there) and copy its `backend/.env` and `deploy/.env` over.
```bash
useradd --create-home --shell /bin/bash rhea-deploy
usermod -aG docker rhea-deploy
apt-get install -y util-linux curl git     # flock, curl, git (usually already present)
install -d -o rhea-deploy -g rhea-deploy -m 0755 /opt/rhea
install -d -o rhea-deploy -g rhea-deploy -m 0750 /var/lib/rhea-deploy
sudo -u rhea-deploy git clone https://github.com/JustCLE4R/rhea.git /opt/rhea
# secrets stay untracked and only readable by rhea-deploy:
install -o rhea-deploy -g rhea-deploy -m 0600 /path/to/old/backend/.env /opt/rhea/backend/.env
install -o rhea-deploy -g rhea-deploy -m 0600 /path/to/old/deploy/.env  /opt/rhea/deploy/.env   # e.g. COMPOSE_PROFILES=worker
```
The compose profiles come from `deploy/.env` (`COMPOSE_PROFILES=worker` on a server that runs the worker); `deploy.sh` never hard-codes them.

**2. Install the guard (root-owned, outside the repo and the runner directory).**
```bash
install -d -o root -g root -m 0755 /etc/rhea
install -o root -g root -m 0755 /opt/rhea/deploy/runner-guard.sh /etc/rhea/runner-guard.sh
```
Reinstall it the same way whenever `deploy/runner-guard.sh` changes in the repo (review the diff first; the copy on the server is what protects the machine, so a deploy never updates it).

**3. Install the runner** (GitHub: repository → Settings → Actions → Runners → New self-hosted runner → Linux x64 shows the exact download and the one-time `--token`). As `rhea-deploy`:
```bash
sudo -iu rhea-deploy
mkdir -p ~/actions-runner && cd ~/actions-runner
# download + extract the runner exactly as the GitHub page shows, then:
./config.sh --url https://github.com/JustCLE4R/rhea --token <TOKEN-FROM-THE-PAGE> --labels rhea-deploy --name rhea-home --unattended
echo 'ACTIONS_RUNNER_HOOK_JOB_STARTED=/etc/rhea/runner-guard.sh' >> .env
exit
```
Then as root install it as a service that runs as `rhea-deploy`:
```bash
cd /home/rhea-deploy/actions-runner
./svc.sh install rhea-deploy
./svc.sh start
./svc.sh status
```
The hook is read from the runner's `.env` when the service starts; after any change there, `./svc.sh stop && ./svc.sh start`.

**4. GitHub settings** (repository → Settings):
- **Environments → New environment → `production`** → Deployment branches and tags → *Selected branches and tags* → add `main` only.
- **Actions → General → Fork pull request workflows from outside collaborators** → **Require approval for all outside collaborators**. Never approve a fork run without reading it.
- Keep **Workflow permissions** on *Read repository contents permission*.

**5. First run.**
1. Actions → **deploy** → *Run workflow* on `main` (leave `sha` empty). It must finish green, and its summary lists every check.
2. On the server: `docker compose -f /opt/rhea/deploy/docker-compose.yml ps` shows `(healthy)`, `ss -tlnp | grep -E '2222|3000'` shows only `0.0.0.0:2222`, and `cat /var/lib/rhea-deploy/last-good` is that sha.
3. Push a docs-only commit to `main`; watch `ci` and then `deploy` run by themselves.
4. **Guard test:** push a throwaway branch with a workflow whose job has `runs-on: [self-hosted, rhea-deploy]` and trigger it. The job must fail at *Set up runner* with `runner-guard: REFUSED`. Delete the branch afterwards.
5. Report the run links, the job summary, the `docker compose ps` output and the guard-test result.

> **If the guard test does not refuse** (or every job is refused, including `deploy`), the hook is not seeing the `GITHUB_*` variables you expect: stop the runner (`./svc.sh stop`) and report it. Do not remove the hook.

### Roll back by hand
Fastest, from GitHub: Actions → **deploy** → *Run workflow* → `sha` = an earlier commit of `main` (any commit on `main` works). On the server, as `rhea-deploy`:
```bash
cd /opt/rhea
git fetch origin main
deploy/deploy.sh <full-40-char-sha>        # checks, rolls back to last-good if it fails; add --dry-run to preview
```
A rollback never undoes a migration. If the database change is the problem, fix forward with a new commit.

### Pause deploys
- **Pause:** Actions → **deploy** → ⋯ → *Disable workflow*. `ci` keeps running; nothing deploys until you enable it again. (A deploy already running is not interrupted.)
- **Hard stop:** on the server, `cd ~rhea-deploy/actions-runner && sudo ./svc.sh stop`. Queued deploys wait until the runner is back.
- Deploying by hand on the server still works while paused (`deploy/deploy.sh`, or §5), and takes the same lock.

### A red deploy run
Open the run's **summary** first: it names the commit, the failed check and whether the rollback passed.

| What you see | Meaning | What to do |
| --- | --- | --- |
| `Deploy FAILED` + `Rollback passed every check` | The new commit failed; the site is on the previous good commit | Read the log tail in the job log, fix forward with a new commit |
| `Rollback also failed` | Neither commit passes: the site may be down | On the server read `docker compose -f deploy/docker-compose.yml ps` and `logs`, then redeploy a known-good sha by hand (above) |
| `No rollback: there is no earlier good commit on record` | The first deploy failed; nothing was put back | Read the failure, fix, run the deploy again |
| `Refused: … is not on origin/main` / `tracked files … are modified` | Safety refusal; nothing was changed | Use a sha from `main`; or `git status` in `/opt/rhea` and discard the hand edit (`git checkout -- <file>`) |
| `Refused: another deploy is running` | A manual and an automatic deploy overlapped | Wait and re-run |
| Job fails at *Set up runner* with `runner-guard: REFUSED` | The guard did its job, or its variables are wrong | Expected for any job that is not `deploy.yml` on `main`; for `deploy` itself see the Group B note above |
| Run is *Waiting* for a runner | The runner service is down | `./svc.sh status` / `start` on the server |
| Green run that says *Skipped … no longer the tip of main* | A newer commit exists and deploys itself | Nothing |

State lives outside the repository: `/var/lib/rhea-deploy/last-good` (the last commit that passed every check) and `deploy.lock`. `deploy.sh` never prints `.env` contents.
