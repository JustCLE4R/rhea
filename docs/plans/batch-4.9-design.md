# Batch 4.9 design — Screenshots of short-link destinations

> **Status:** written by Claude Code on 2026-12-17 from the owner's answers (D55). It builds on Batch 4.8 (the preview page, D52–D54).
> **Related:** D22–D24 (worker image, BullMQ, Redis), **D23 (the SSRF egress proxy)**, D27, D41, D52–D55; [`deployment.md`](../design/deployment.md) §4, §8, §9; code: `backend/src/modules/url-shortener/` (`preview.ts`, `preview-page.ts`, `service.ts`, `routes.ts`), `backend/src/infra/egress-proxy.ts`, `backend/src/worker.ts`, `backend/src/modules/media-downloader/queue.ts` (the queue pattern), `backend/Dockerfile`, `deploy/docker-compose.yml`, `deploy/docker-compose.dev.yml`.
> **Build after** the Batch 4.8 image-retry fix. **Live after** Batch 4.5, because it needs the `--profile worker` stack running on the server.

---

## 1. What a visitor gets

The preview page (Batch 4.8) shows a screenshot of the top of the destination page, about 1280×800, as Rhea's server saw it. A caption says when it was taken: "Screenshot taken 12 min ago by this site's server". When there is no usable screenshot, the page shows what 4.8 shows today, the destination's own preview image. Nothing else on the page changes, and it never waits for a screenshot.

## 2. Flow

```text
create link (API) ──enqueue──►  BullMQ queue `link-screenshot`  (Redis, worker profile)
visit /s/:code    ──if missing or older than ~60 min, enqueue (deduplicated)──►
                                   │ worker, concurrency 1
                                   ▼
                     drives the browser container over its control channel
                     browser ──all traffic──► egress proxy ──public IPs only──► internet
                                   │
                                   ▼
            Redis  shot:<sha256(targetUrl)>  = WebP bytes + { takenAt, finalUrl, status }
                                   │
GET /s/:code/screenshot  ◄── backend reads it (404 when there is none)
```

- **One job per destination at a time.** The job id is derived from the target URL, so a burst of visits or two links to the same URL produce one job. There is also a global cap (for example 60 screenshots an hour) and a queue-length cap. Past either cap, nothing is queued and the page shows the fallback.
- **Storage:** Redis, with a TTL (for example 7 days for a success, 15 minutes for a failure marker, so a failing site isn't retried on every visit). No disk files and no cleanup job. The size per image is capped (for example 400 KB of WebP).
- **Not captured:**
  - blocked destinations (the 4.8 hard stop);
  - destinations that 4.8 found to be downloads or any other non-HTML content (from its cached fetch);
  - an expired or deleted link.
  
  The page fetch in 4.8 stays as it is. The screenshot is a separate, later step.
- **When it's off:**
  - `URL_SHORTENER_SCREENSHOTS_ENABLED`, default `false`;
  - or Redis or the worker profile isn't running;
  - or the browser is unreachable.
  
  The page then behaves exactly as in 4.8, and nothing errors.

## 3. Isolation: the part that makes this acceptable

The browser runs every script of an untrusted page and loads whatever the page names. It must not be able to reach anything of yours, and a browser exploit must land somewhere with nothing in it.

| # | Requirement | Stops |
| --- | --- | --- |
| 1 | The browser is a **separate container** (its own `backend/Dockerfile` target or Dockerfile). It holds no `.env`, no credentials and no repo code beyond what it needs, and it runs non-root, `read_only`, `no-new-privileges`, with `tmpfs` for its profile and temp files, `mem_limit` (about 1 GB), `cpus` (about 1) and `pids_limit` | A compromised renderer finding secrets or filling the host |
| 2 | Its **only network** is a new `internal: true` network (for example `browser_net`) shared with the worker and the egress proxy. It is **not** on `tools_net`, gets no `extra_hosts`/`host.docker.internal`, and publishes no ports | Reaching Redis, MySQL, the backend, the gateway, the host or the LAN directly |
| 3 | **All traffic goes through the egress proxy** (D23): Chromium is started with that proxy for every scheme, the proxy is the only route out, `--proxy-bypass-list` does not exempt anything, and WebRTC can't send non-proxied UDP. The proxy runs **outside** the browser container (in the worker, or in its own minimal container with no secrets), listens only on `browser_net`, and keeps refusing non-public addresses for every request, including subresources, redirects and WebSockets | SSRF into the private network through the page's own requests |
| 4 | **Only the worker can drive the browser.** The control channel (CDP or a Playwright server) listens only on `browser_net` and requires a secret that the browser container receives at start (not from `.env` files it can read back to a page) | Anything else on that network taking control of the browser |
| 5 | **A fresh, empty context per job:** no cookies, storage or cache kept; downloads, permissions (camera, mic, geolocation, notifications, clipboard), pop-ups and non-`http(s)` navigations refused; the browser process restarted after a small number of jobs (for example 20) or any crash | One page's state or a stuck renderer affecting the next |
| 6 | **Chromium's own sandbox on** if it can run under the container's seccomp profile (for example with Chrome's published seccomp profile); if it can't, `--no-sandbox` is a **recorded Builder's Call**, and rows 1–5 are the containment | Escaping the renderer within the container |
| 7 | **Hard limits per job:** navigation about 15 s; settle for up to about 3 s after `load`; viewport 1280×800 at scale 1; one viewport screenshot (never full page); the job is killed at about 25 s whatever happens | Heavy or hostile pages tying up the worker |
| 8 | **Kept patched:** the browser comes from a maintained source (Debian's `chromium` package, or a Playwright-matched build), the image is rebuilt with every deploy, and `docs/design/workflow.md`'s maintenance cadence gains "rebuild the browser image at least monthly even without code changes" | An old browser becoming the server's weakest point |

## 4. What gets stored and when it counts as usable

- **Kept:** the WebP, `takenAt`, the final URL and the main response status.
- **A bot challenge (D55 point 3):** a short heuristic list in one constant decides when a screenshot shows a challenge or a block page, and such a screenshot is stored as `challenge`, which the page doesn't show. Signals include:
  - Cloudflare's `/cdn-cgi/challenge-platform` and a `cf-mitigated` header;
  - titles such as "Just a moment…" and "Attention Required!";
  - a main-frame `403`/`429`/`503`;
  - an hCaptcha / reCAPTCHA / Turnstile frame covering the viewport.

  It is tested against fixtures and tuned later without a design change.
- **Never shown:** a blank page (uniform pixels) and an error page from the browser itself.

## 5. The page and routes (changes to Batch 4.8)

- `GET /s/:code/screenshot`:
  - serves the stored WebP (`Cache-Control: private, max-age=300`, `nosniff`), or 404;
  - uses the same rate limit as the other `/s/` routes;
  - expiry and deletion apply.
- **Order of images:** a usable screenshot, then the destination's own preview image (4.8), then nothing. If the owner approves the separate site-icon / letter-tile fallback proposal, it comes after that.
- **Chat unfurls** keep using the destination's own `og:image` when it has one (it was made for unfurls); the screenshot is used only when it has none.
- The CSP needs no change (`img-src 'self'`).
- **Accessibility:** `alt` = "Screenshot of <host>", and the caption is text, not part of the image.

## 6. Configuration and Compose

- **Env, all off or conservative by default:**
  - `URL_SHORTENER_SCREENSHOTS_ENABLED`;
  - the hourly cap;
  - the refresh age;
  - the browser endpoint;
  - the control secret, generated per deploy, or provided only to the worker and the browser container.
- **`deploy/docker-compose.yml`:** the browser service and `browser_net` under the existing `worker` profile, so nothing new runs by default. The worker joins `browser_net`. If the egress proxy is split out, it joins `browser_net` plus a network with internet access, never `tools_net`.
- **`deploy/docker-compose.dev.yml`:** the same, so the user path can be checked locally.
- **Sizes:** report how much bigger the images are and the browser container's memory while idle and while working.

## 7. Tests that must exist

- **Pure:** the challenge heuristic, the "usable screenshot" rules, the job-id derivation, the refresh-age and cap decisions, the image-order choice on the page.
- **Backend (`buildApp` + `inject`, fake queue and fake Redis):**
  - creation enqueues;
  - a visit enqueues only when missing or stale, once per burst;
  - caps respected;
  - `/screenshot` 200/404;
  - blocked and download targets never enqueued;
  - the flag off changes nothing from 4.8.
- **Worker job against the local fixture server through the egress proxy:**
  - a normal page produces a WebP;
  - a page that fetches `http://127.0.0.1`, `http://169.254.169.254` and `http://host.docker.internal` sees all three refused, and the proxy log shows the refusals;
  - a page that tries a download, a pop-up and a WebRTC connection is refused;
  - a page that never finishes loading is killed at the job limit;
  - a challenge fixture is stored as `challenge`.
- **Isolation, as a scripted check (not a unit test), from inside the browser container:**
  - Redis, MySQL (`host.docker.internal:3306`), the backend (`backend:3000`) and the gateway are all unreachable;
  - only the proxy is reachable;
  - no `.env` is present.

## 8. Out of scope

Full-page or mobile screenshots, clicking cookie banners, logging in, screenshots for non-HTML destinations, and a hosted screenshot service.
