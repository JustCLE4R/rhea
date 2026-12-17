# Media Downloader (backend)

> **Related:** [backend-and-database.md](backend-and-database.md) · [deployment.md](deployment.md) · [security-and-privacy.md](security-and-privacy.md). Index: [README.md](README.md).

Server-side tool that inspects a public media URL and downloads a chosen format with yt-dlp.
Backend + frontend page (`frontend/src/tools/media/media-downloader/`, `/tools/media-downloader`, `executionMode: 'server-async'`). Decisions: D22–D26. Deployment: `deployment.md` §8.

> Intended use: media you own, have permission to download, or are otherwise legally entitled to
> access. The tool does not bypass DRM, logins, paywalls, age gates or other access controls, and
> public availability is not permission to download or redistribute. Keep it behind Cloudflare
> Access (`security-and-privacy.md` §9) as a personal tool.

---

## 1. Architecture

```text
Browser ──/api/v1/media-downloader/*──▶ tools-gateway (nginx) ──▶ backend (API, Alpine, no binaries)
                                                                     │  validate URL (DNS, SSRF)
                                                                     │  BullMQ producer ─────────┐
                                                                     │  Prisma → MySQL tools_db   │
                                                                     │  stream file from volume   │
                                                         Redis (tools_net) ◀───────────────────────┘
                                                                     │
                                         worker (Debian slim: yt-dlp + ffmpeg + Deno)
                                           ├─ media-inspect   (concurrency 2): yt-dlp -J
                                           ├─ media-download  (concurrency 2): yt-dlp -f …, ffmpeg merge
                                           ├─ media-maintenance (every 15 min): expiry, crash recovery
                                           └─ egress proxy (127.0.0.1) ◀── every yt-dlp connection
                                                    │ public IPs only
                                                    ▼ internet
                          shared volume tmp_files:/data/tmp/media-downloader/jobs/<jobId>/
```

- **Inspection** is a short BullMQ job; the API waits for the result (`waitUntilFinished`) so
  the HTTP call stays synchronous (≤ inspect timeout + 15 s). Results are cached in Redis for
  `MEDIA_DOWNLOADER_INSPECTION_TTL_MINUTES` under an opaque `mediaId`.
- **Downloads** are BullMQ jobs whose id equals the DB row id. No automatic retries.
- **Cancellation**: the API flips the row to `cancelled` (compare-and-set), removes a waiting
  BullMQ job, or publishes on `media-downloader:cancel`; the owning worker calls
  `worker.cancelJob()` → `AbortSignal` → the runner kills yt-dlp's whole process group.
- **Files** are written by the worker into a per-job directory on the shared volume and streamed
  by the API. Storage keys (`<jobId>/media.<ext>`) are never returned to clients.

### Code map (`backend/src/`)

| Path | Responsibility |
| --- | --- |
| `infra/net-guard.ts` | IP classification (all private/reserved ranges, IPv4-mapped/NAT64/6to4/Teredo), URL validation, DNS resolution |
| `infra/egress-proxy.ts` | Loopback forward proxy (CONNECT + plain HTTP) that re-resolves and vets every destination, connecting to the vetted IP |
| `infra/runner.ts` | `spawn` with arg arrays, no shell, minimal env, timeouts, output caps, process-group kill |
| `infra/{prisma,redis,logger}.ts` | Prisma 7 + MariaDB adapter, ioredis (fail-fast vs blocking), pino |
| `modules/media-downloader/routes.ts` | Thin Fastify routes, rate limits, file streaming with `Range` |
| `…/service.ts` | API rules: selection validation, limits, token auth, cancel/delete, health |
| `…/extractor/types.ts` | `MediaExtractor` interface (add another engine by implementing it) |
| `…/extractor/ytdlp*.ts` | yt-dlp args, JSON normalisation, progress parsing, error mapping |
| `…/worker/processors.ts` | `processInspect`, `processDownload`, `processMaintenance` |
| `…/repository.ts` | `MediaJobRepository` (Prisma + in-memory), conditional status updates |
| `…/storage.ts` | `MediaStorage` (local disk; S3-ready interface) |
| `…/queue.ts` | BullMQ producer, Redis inspection/engine-status store |
| `…/job-state.ts` | State machine |
| `worker.ts` | Worker entrypoint (`dist/worker.js`) |
| `shared/src/media-downloader.ts` | Zod contracts for every request/response |

---

## 2. REST API (`/api/v1/media-downloader`)

Success bodies are bare JSON objects (project convention, no envelope). Errors are RFC 9457
`application/problem+json` with a machine-readable `code` (§4). Schemas: `@rhea/shared`.

| Method & path | Auth | Purpose |
| --- | --- | --- |
| `GET /platforms` | – | Known platforms (`mediaPlatformsResponseSchema`). Other yt-dlp sites also work; generic web pages do not. |
| `GET /health` | – | `{ status: ok\|degraded\|disabled, queue, engine }`; 503 unless `ok`. No paths or config exposed. |
| `GET /thumbnails/:mediaId` | `mediaId` (rate-limited) | Same-origin proxy for the inspection's thumbnail (image bytes; 410 if the inspection expired, 404 if it can't be loaded). |
| `POST /inspect` | rate-limited | Body `{ url }` → `MediaInfo` (`mediaId`, metadata, `formats`, curated `options`, `subtitles`, `downloadable`, `unavailableReason`). |
| `POST /jobs` | rate-limited | Body (one of) `{ kind: 'video', mediaId, formatId }`, `{ kind: 'audio', mediaId, formatId, audioFormat? }`, `{ kind: 'subtitle', mediaId, language, automatic?, subtitleFormat? }` → **202** `{ jobId, accessToken, status }`. |
| `GET /jobs/:jobId` | `x-job-token` | Status, progress (0–100), bytes, speed (B/s), ETA (s), file name/size when done, error. |
| `GET /jobs/:jobId/file` | `x-job-token` or `?token=` | Streams the finished file (`Content-Disposition: attachment`, `Accept-Ranges`, single `Range` → 206). |
| `DELETE /jobs/:jobId` | `x-job-token` | Cancels an active job, or deletes a finished file early. Idempotent; returns the job. |

- `formatId` must come from the inspection: a raw format id (`18`) or `video+audio` (`137+140`,
  video first). Anything else → `UNSUPPORTED_FORMAT`.
- `audioFormat`: `original` (no re-encode) | `m4a` | `mp3` | `opus` | `wav` | `flac`. Extracting
  audio from a muxed video always converts (to `m4a` for `original`).
- The **access token** is returned once; only its SHA-256 is stored. Unknown job and wrong token
  both answer `404 JOB_NOT_FOUND`. There is no "list my jobs" endpoint (no accounts).
- Responses for job endpoints send `Cache-Control: no-store`; file responses add `nosniff` and
  `Referrer-Policy: no-referrer`. Query strings are never logged.

### Example

```bash
B=https://tools.yudistira.dev/api/v1/media-downloader
curl -s -X POST $B/inspect -H 'content-type: application/json' -d '{"url":"https://www.youtube.com/watch?v=jNQXAC9IVRw"}'
# → { "mediaId": "…", "options": [ { "formatId": "18", "kind": "video", "label": "240p · MP4 · H.264 + AAC", … } ], … }
curl -s -X POST $B/jobs -H 'content-type: application/json' -d '{"kind":"video","mediaId":"…","formatId":"18"}'
# → 202 { "jobId": "…", "accessToken": "…", "status": "queued" }
curl -s $B/jobs/<jobId> -H 'x-job-token: <token>'
curl -OJ "$B/jobs/<jobId>/file?token=<token>"
```

---

## 3. Job lifecycle

`queued → inspecting → downloading ⇄ processing → completed → expired`; any non-terminal state →
`failed` | `cancelled`. Every status write is a conditional update (`WHERE status IN (allowed
sources)`), so an API cancel racing a worker completion can never resurrect a job; the loser
cleans up its files.

- Progress is aggregated across sequential video/audio streams (download 0–95 %, post-processing
  97 %, done 100 %) and written to MySQL at most ~1×/s.
- Finished files expire after `MEDIA_DOWNLOADER_FILE_TTL_MINUTES` (default 60); rows are deleted
  `MEDIA_DOWNLOADER_JOB_RETENTION_DAYS` after they end.
- **Crash recovery** (maintenance, also run at worker start): active rows whose BullMQ job is not
  alive (or overdue past job timeout + 10 min) → `failed`; orphan directories > 10 min old are
  removed. A worker SIGTERM aborts running downloads and marks them `failed` ("server restart").

### Database (`backend/prisma/schema.prisma`)

One table, `media_download_jobs` (migration `20261201000000_media_downloader`): token hash, hashed
client IP, kind, canonical URL, platform, format, validated options (JSON), status/progress
fields, opaque output key, file name/MIME/size, error code/message, timestamps. Indexes:
`(status, expiresAt)`, `(clientKey, status)`, `(createdAt)`. No `MediaMetadata` table: inspections
are short-lived and live in Redis. No `userId` yet; add a nullable FK when accounts exist.

---

## 4. Error codes

| Code | HTTP | Meaning |
| --- | --- | --- |
| `INVALID_URL` | 400 | Malformed, non-http(s), credentials, non-default port, unresolvable, invalid body |
| `PRIVATE_URL_NOT_ALLOWED` | 400 | Resolves to / redirects into private, loopback, link-local, metadata or internal hosts |
| `UNSUPPORTED_PLATFORM` | 422 | No yt-dlp site extractor (generic pages are refused) |
| `PLAYLIST_NOT_SUPPORTED` / `LIVE_NOT_SUPPORTED` | 422 | Single, finished media only |
| `MEDIA_NOT_FOUND` / `MEDIA_UNAVAILABLE` | 404 / 422 | Removed, unavailable, not yet premiered |
| `MEDIA_PRIVATE` / `AUTHENTICATION_REQUIRED` / `AGE_RESTRICTED` | 403 | Needs sign-in (never bypassed) |
| `GEO_RESTRICTED` | 451 | Not available in the server's region |
| `DRM_PROTECTED` | 422 | All formats are DRM-protected |
| `DURATION_LIMIT_EXCEEDED` / `FILE_TOO_LARGE` | 422 / 413 | Over configured limits (checked up front and during download) |
| `UNSUPPORTED_FORMAT` | 422 | Selection not in the inspection, needs ffmpeg that is disabled, subtitles missing |
| `INSPECTION_EXPIRED` | 410 | `mediaId` unknown/expired — inspect again |
| `EXTRACTION_FAILED` / `DOWNLOAD_FAILED` / `PROCESSING_FAILED` | 502 / 502 / 500 | yt-dlp / ffmpeg failure (also bot checks and platform rate limits) |
| `EXTRACTION_TIMEOUT` | 504 | Source too slow |
| `RATE_LIMITED` / `TOO_MANY_ACTIVE_JOBS` | 429 | Per-IP request or concurrency limit (`Retry-After` on the former) |
| `QUEUE_FULL` / `SERVICE_DISABLED` | 503 | Backpressure; feature off, worker down, or Redis unavailable |
| `STORAGE_LIMIT_EXCEEDED` | 507 | Disk budget / free-space floor reached (recorded on the job) |
| `JOB_NOT_FOUND` / `JOB_NOT_READY` / `JOB_EXPIRED` / `JOB_CANCELLED` / `JOB_FAILED` | 404 / 409 / 410 / 409 / 409 | Job access |
| `INTERNAL_ERROR` | 500 | Unexpected; details only in server logs |

yt-dlp stderr is mapped by pattern (`extractor/ytdlp-errors.ts`, fixture-tested). yt-dlp messages
are not a stable API: unknown messages fall back to `EXTRACTION_FAILED` / `DOWNLOAD_FAILED`.
Raw stderr (last 4 KB) is logged by the worker (`yt-dlp run failed`), never returned.

---

## 5. Security model

1. **URL check (API and again in the worker):** WHATWG parsing normalises decimal/hex/octal/short
   IPv4 forms; http(s), ports 80/443, no credentials; single-label and internal suffixes
   (`.local`, `.internal`, `host.docker.internal`, …) refused; every A/AAAA record must be public
   (a mixed answer is refused as a rebinding setup).
2. **Known sites only:** `--use-extractors default,-generic`; a `Generic` extractor result is refused.
3. **Egress proxy (the real boundary):** yt-dlp runs with `--proxy http://127.0.0.1:<port>`, and
   `--downloader native` keeps HLS/DASH inside yt-dlp, so ffmpeg never opens sockets. The proxy
   resolves each host itself, refuses non-public IPs and non-allowlisted ports
   (`MEDIA_DOWNLOADER_EGRESS_PORTS`), and connects to the exact vetted IP — redirects, CDNs and
   rebinding are all covered. Formats using other protocols (RTMP, …) are reported as not downloadable.
4. **Process hardening:** fixed binary paths, argument arrays, URL after `--`, `--ignore-config`,
   `--no-cache-dir`, `--no-cookies`, minimal env (no secrets inherited), per-run timeouts, stdout
   cap, process-group kill, compose `init: true`, `pids_limit`, read-only root FS, non-root user.
5. **API limits:** body 4 KB on POSTs, per-IP rate limits (Redis-backed), per-IP active jobs,
   global queue cap, file-size/duration caps, disk budget + free-space floor, file TTL.
6. **Files:** internal names only (`media.<ext>`), strict key regex + path containment +
   `realpath` checks, MIME from a fixed extension table, sanitised `Content-Disposition`.
7. **Access:** unguessable job id + 256-bit token (hash stored, constant-time compare), plus
   Cloudflare Access in front of the whole feature.
8. **Thumbnail proxy (API):** fetches only the thumbnail URL yt-dlp reported for a cached inspection
   (never a client URL) with `infra/safe-fetch.ts`: vetted public IP pinned via a custom `lookup`
   (SNI/Host unchanged), every redirect re-validated, ports 80/443, 2 MB cap, 10 s timeout, image
   signature sniffing (JPEG/PNG/WebP/GIF/AVIF; SVG refused), `nosniff` + `sandbox` CSP on the
   response, 100-entry in-memory cache until the inspection expires.
9. **Optional network layer:** host firewall rule dropping traffic from the Docker network to
   RFC 1918 ranges (`deployment.md` §8) — keep the `host.docker.internal:3306` exception for MySQL.

Cookies/authenticated downloads are **not supported** by design. If ever added, they must be a
separate, explicitly consented feature with encrypted, short-lived, per-user storage.

---

## 6. Configuration

All variables are validated at startup (`backend/src/config/env.ts`); see `backend/.env.example`.
`MEDIA_DOWNLOADER_ENABLED=true` requires `DATABASE_URL` (never the `minecraft` DB — rejected at
boot) and `REDIS_URL`. Defaults:

| Variable | Default | Notes |
| --- | --- | --- |
| `MEDIA_DOWNLOADER_ENABLED` | `false` | Routes answer 503 `SERVICE_DISABLED` when off |
| `MEDIA_DOWNLOADER_STORAGE_PATH` | `/data/tmp/media-downloader` | Shared volume |
| `MEDIA_DOWNLOADER_YTDLP_PATH` / `_FFMPEG_PATH` / `_DENO_PATH` | preset in worker image | Empty ffmpeg → no merge/convert; empty Deno → degraded YouTube |
| `MEDIA_DOWNLOADER_MAX_FILE_SIZE_MB` | 1024 | Up-front + watchdog |
| `MEDIA_DOWNLOADER_MAX_DURATION_SECONDS` | 14400 | |
| `MEDIA_DOWNLOADER_MAX_CONCURRENT_JOBS` | 2 | Worker download concurrency |
| `MEDIA_DOWNLOADER_MAX_QUEUED_JOBS` | 10 | Waiting jobs before `QUEUE_FULL` |
| `MEDIA_DOWNLOADER_MAX_JOBS_PER_CLIENT` | 2 | Active jobs per IP |
| `MEDIA_DOWNLOADER_INSPECT_CONCURRENCY` / `_INSPECT_TIMEOUT_SECONDS` | 2 / 60 | |
| `MEDIA_DOWNLOADER_JOB_TIMEOUT_SECONDS` | 1800 | Hard kill |
| `MEDIA_DOWNLOADER_INSPECTION_TTL_MINUTES` / `_FILE_TTL_MINUTES` | 30 / 60 | |
| `MEDIA_DOWNLOADER_CLEANUP_INTERVAL_MINUTES` / `_JOB_RETENTION_DAYS` | 15 / 7 | |
| `MEDIA_DOWNLOADER_STORAGE_MAX_MB` / `_MIN_FREE_DISK_MB` | 10240 / 2048 | |
| `MEDIA_DOWNLOADER_RATE_LIMIT_INSPECT` / `_JOBS` / `_WINDOW_SECONDS` | 10 / 5 / 60 | Per IP |
| `MEDIA_DOWNLOADER_EGRESS_PORTS` | `80,443` | |

---

## 7. Extraction engine: yt-dlp

- **Why:** 1,800+ site extractors, frequent official releases, structured JSON (`-J`) and
  templated progress, explicit DRM flags. Rejected: official platform APIs (YouTube/TikTok/
  Instagram APIs don't serve media files), cobalt (separate AGPL service, narrower coverage),
  Node wrappers (`yt-dlp-wrap`, `youtube-dl-exec`: lag releases or download binaries at install).
- **Pinned:** `YTDLP_VERSION` (and `DENO_VERSION`) build args in `backend/Dockerfile`; installed
  with `pip install "yt-dlp[default,curl-cffi]==…"`: `[default]` bundles `yt-dlp-ejs`; `[curl-cffi]`
  adds browser TLS impersonation that some extractors require (without it yt-dlp warns "no
  impersonate target is available"). curl_cffi honours `--proxy`, so the egress proxy still applies.
  Since 2025.11 YouTube needs an external JS runtime; Deno is yt-dlp's default because it runs
  player code sandboxed.
- **Updating:** bump `YTDLP_VERSION` → `docker compose … --profile worker build worker` → run the
  `deployment.md` §8 smoke check → `GET /health` shows the new version. Platforms break regularly; expect to
  update every few weeks. Never auto-update at runtime (unpinned code in production).

---

## 8. Frontend page

`frontend/src/tools/media/media-downloader/` (category `media`): `api.ts` (thin `apiFetch` client),
`logic.ts` (pure helpers, tested), `JobList.tsx`, `index.tsx`.

- Flow: paste link → **Inspect** → pick Video / Audio (+ optional conversion) / Subtitles → **Download**
  → the job is polled (1 s while transferring, 2.5 s while queued) → **Save file** (`<a download>` to
  `/jobs/:id/file?token=…`) or **Delete from server**; active jobs can be cancelled.
- Job tokens live only in React state (never storage, per `security-and-privacy.md`); a `beforeunload` prompt warns while
  downloads are pending/ready. Reloading the page loses access (files still expire server-side).
- `GET /health` drives a banner when the service is disabled, degraded or unreachable.
- Thumbnails load from the same-origin proxy (`GET /thumbnails/:mediaId`), keeping the CSP at
  `img-src 'self'` and visitor IPs away from platform CDNs; on error the placeholder is shown.

## 9. Known limitations

- Login-only, private, members-only, age-gated, DRM and paywalled media are refused (by design).
- **YouTube rate limits** (observed locally 2026-12-01 after ~10 requests in a few minutes from one
  home IP): `HTTP Error 429` → "Unable to fetch GVS PO Token … Missing required Visitor Data" →
  "Sign in to confirm you're not a bot". Mapped to `EXTRACTION_FAILED` ("temporarily blocking").
  It clears on its own after minutes to hours; each inspection and each download costs at least one
  YouTube page request. No workaround is implemented: cookies are out of scope by design; a PO-token
  provider (e.g. the `bgutil` yt-dlp plugin, an extra container) or an inspection cache to cut
  repeat requests are possible future mitigations.
- **Vimeo** increasingly answers "The web client only works when logged-in" even for public videos
  → `AUTHENTICATION_REQUIRED` (correct: login-only media is refused).
- Instagram, Facebook and TikTok change often and frequently demand login; reliability depends on
  the yt-dlp version. Twitch: clips and VODs only. Live streams and playlists are not supported.
- `fileSize` is often unknown (`null`) or approximate before download.
- The per-IP limits assume nginx forwards the real client IP (`CF-Connecting-IP`, `deployment.md` §3).
- Progress is polled (`GET /jobs/:id`); there is no SSE stream yet.
- One worker container; horizontal scaling = more `worker` replicas (BullMQ handles distribution;
  the shared volume must then be network storage or replaced by an S3 `MediaStorage`).

## 10. Future work

SSE progress endpoint; S3-compatible `MediaStorage`; per-user jobs once accounts exist; metrics
export (Prometheus) from the maintenance report and job durations; Redis-backed thumbnail cache if
the API ever runs as multiple replicas (the current cache is per process, 100 entries).
