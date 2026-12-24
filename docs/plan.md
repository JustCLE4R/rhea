# Rhea — Implementation Plan

> **Status:** Phases 1–3 done (92 browser tools, incl. Batch 3.10 Photo Collage (D72, D73; built 2026-12-24, gateway checked, not committed) and its follow-up Batch 3.10.1 (flip icons, snapping while resizing; D74, D75; built 2026-12-24, checked in `pnpm dev`, not committed), Batch 3.12 (OCR reads only the areas drawn on an image, D76–D79; built 2026-12-24, checked in `pnpm dev` and the production build, not committed), Batch 3.9 (systemd unit builder, Terbilang, Audio trimmer, D66–D71, gateway checked 2026-12-18), Batch 3.6 OCR (its `/ocr/` gateway CSP checked on Docker Desktop on 2026-12-17), Batch 3.7 Text to Image (gateway checked 2026-12-24) and Batch 3.8 PDF Compressor (D60–D64, gateway checked 2026-12-17), built; the real-server run stays in Batch 4.5); open: Batch 3.11 (Photo Collage captions, layouts, filters and the saved draft, D72, design in `docs/plans/batch-3.10-design.md` §11; captions snap and resize like photos, D74); Phase 4 in progress: Batches 4.1–4.4 done (Fastify API, Prisma + `tools_db`, Media Downloader, URL Shortener). Batch 4.4.5 done (`.mjs` MIME fix, PDF tools work through the gateway); Batch 4.4.6 done (one `Cache-Control`, 404s never cached); Batch 4.8 done (short-link preview page, D52/D53); Batch 4.9 done (destination screenshots from an isolated browser, D55–D59; both need their real-server smoke check in Batch 4.5); open: Batch 4.9.1 (the browser network must not reach the host, D65; found on the server 2026-12-18); open: Batch 4.5 (server check, **owner runs it on the server**), Batch 4.6 (chunked uploads), Batch 4.7 (fast server-sync tools), and the platform follow-ups P.1 (eager JS budget), P.2 (`RuleTester`), P.3 (URL search params), P.4 (flaky app-shell tests; `pnpm check` fails under load until it lands, so it is the natural next batch), P.5 (continuous deployment, D41; blocked until 4.5 and P.4). The order is the owner's call; nothing is scheduled until the owner says "next" or names a batch.
> **Source of truth:** [`docs/design/README.md`](design/README.md) and the files it lists. Where anything here disagrees with `docs/design/` or [`docs/decisions.md`](decisions.md), those win.
> **Tracking:** each batch is ticked (`[x]`) with its commit hash once it is verified on the real user path and `pnpm check` is green, so any fresh session can pick up where the last one stopped.
> **Retention:** this file keeps one line per finished batch and the **most recent finished batch in full**. When a batch is ticked, the previous one's full text moves to [`docs/plans/done-batches.md`](plans/done-batches.md) and leaves a one-line entry with a `details` link here (`node .claude/skills/rhea-plan/scripts/archive-done.mjs`).

**Goal:** Grow **Rhea** (`tools.yudistira.dev`), a self-hosted platform of small, independent utility tools, to 100+ tools without it becoming a tightly coupled monolith: browser tools first, then server-sync and server-async tools behind the same origin.

**Architecture:** A pnpm monorepo (`frontend`, `shared`, `backend`, plus `deploy/`). The Vite + React SPA auto-discovers each tool folder through `import.meta.glob`; every tool is a lazy chunk rendered by `ToolHostPage`. The Fastify 5 API and the BullMQ worker sit behind the same nginx gateway (`/api/*`, `/s/*`), with Prisma 7 on the aaPanel MySQL `tools_db` database. See [`architecture.md`](design/architecture.md).

**Tech stack:** Node ≥ 22 · pnpm 12 · TypeScript 6 (strict) · Vite 8 (Rolldown) · React 19 · TanStack Router · Tailwind CSS v4 · shadcn/ui · Zustand · Zod · Vitest · Fastify 5 · Prisma 7 · BullMQ + Redis · yt-dlp / ffmpeg / Deno (worker) · nginx · Docker Compose · Cloudflare Tunnel · GitHub Actions.

---

## 1. Global constraints (non-negotiable)

The full list is "Rules that apply everywhere" in [`docs/design/README.md`](design/README.md) (the same rules as `AGENTS.md` §2). In one line each:

1. Zero-touch tool registration: one folder per tool, nothing else changes.
2. `meta.ts` stays tiny; no cross-tool imports; app code never imports tools.
3. Pure, tested `logic.ts`; every tool renders through `ToolHostPage`.
4. Tool state stays local; only shell preferences are persisted.
5. `frontend/` and `backend/` meet only through `@rhea/shared`.
6. One origin, one published port (`0.0.0.0:2222` on the gateway); never touch the `minecraft` database.
7. Code and structured data use the lazy `CodeEditor`.
8. `pnpm check` green before anything is called done; never skip or weaken a test.

## 2. Review focus (high-risk failure modes)

What audits look for first, from `AGENTS.md` §7 and past drift:

- A tool that needed an edit outside its folder (router, sidebar, dashboard, registry).
- Something heavy imported in `meta.ts`, or a broad `codeSplitting` group that drags tool code into the dashboard.
- **Eager JS growing past the 220 kB budget** without anyone noticing (it did: 222.8 kB at `0551b27`, 227.6 kB after the 2026-12-02 batch; [`performance-and-dependencies.md`](design/performance-and-dependencies.md) §1).
- `setState` inside `useEffect` to derive data; tool data in the global store.
- The inline theme script changed without updating the CSP hash in `deploy/nginx.conf`.
- A backend, worker or Redis port published; a server feature enabled without Cloudflare Access.
- `AGENTS.md` §1 or the agent memory claiming a state that no longer matches the code (the old handoff still said 72 tools at 87).

## 3. Package map

| Package | What it holds | Spec |
| --- | --- | --- |
| `frontend/` (`@rhea/frontend`) | SPA shell, registry, tool-kit, every tool under `src/tools/<category>/<slug>/`, `/sandbox/*` pages | [`frontend.md`](design/frontend.md), [`tools.md`](design/tools.md) |
| `shared/` (`@rhea/shared`) | Zod API contracts, framework-agnostic TS source | [`codebase-reference.md`](design/codebase-reference.md) §7 |
| `backend/` (`@rhea/backend`) | Fastify 5 API, BullMQ worker, Prisma schema, Docker targets `runner` / `worker` / `migrate` | [`backend-and-database.md`](design/backend-and-database.md), [`media-downloader.md`](design/media-downloader.md) |
| `deploy/` | Compose files, `nginx.conf` | [`deployment.md`](design/deployment.md) |

---

## 4. Phased batch plan

### Phase 1: Platform foundation

*Done when: the shell, registry, tool-kit and starter tools pass the Phase 1 acceptance checklist.*

- [x] **Batch 1.1 — Platform foundation: workspace, shell, registry, tool-kit and starter tools** · [details](plans/done-batches.md#batch-11)
- [x] **Batch 1.2 — Phase 1 follow-ups: CSP and CI** · [details](plans/done-batches.md#batch-12)

### Phase 2: Core browser developer & productivity tools

*Done when: the developer and productivity tools run fully in the browser.*

- [x] **Batch 2.1 — Developer tools** · [details](plans/done-batches.md#batch-21)
- [x] **Batch 2.2 — Productivity tools** · [details](plans/done-batches.md#batch-22)
- [x] **Batch 2.3 — Options bar components and the lazy `CodeEditor`** · [details](plans/done-batches.md#batch-23)

### Phase 3: Generators & browser-side media / light PDF

*Done when: generators, image, network and light PDF tools run fully in the browser, with live PDF previews.*

- [x] **Batch 3.1 — Generators & Security tools** · [details](plans/done-batches.md#batch-31)
- [x] **Batch 3.2 — Image tools** · [details](plans/done-batches.md#batch-32)
- [x] **Batch 3.3 — Network & Sysadmin tools** · [details](plans/done-batches.md#batch-33)
- [x] **Batch 3.4 — Light PDF tools** · [details](plans/done-batches.md#batch-34)
- [x] **Batch 3.5 — The 14 browser tools requested 2026-12-01 (D28–D31)** · [details](plans/done-batches.md#batch-35)
- [x] **Batch 3.6 — OCR: text and code from images and PDFs, in the browser ([tools.md](design/tools.md), [security-and-privacy.md](design/security-and-privacy.md) §8, [deployment.md](design/deployment.md) §3, D35, D36)** *(owner request 2026-12-17; touches `deploy/nginx.conf`, so the CSP check needs the production compose file)* · [details](plans/done-batches.md#batch-36)
- [x] **Batch 3.7 — Text to Image: a mini editor that turns styled text into a downloadable picture ([tools.md](design/tools.md), [ui-ux-and-accessibility.md](design/ui-ux-and-accessibility.md), [security-and-privacy.md](design/security-and-privacy.md) §8, D16, D47)** *(owner request 2026-12-17)* · [details](plans/done-batches.md#batch-37)
- [x] **Batch 3.8 — PDF Compressor: smaller PDFs in the browser, keeping the text or turning pages into images ([tools.md](design/tools.md), [security-and-privacy.md](design/security-and-privacy.md) §8, [performance-and-dependencies.md](design/performance-and-dependencies.md), D60)** *(owner request 2026-12-17; browser only, buildable now)* · [details](plans/done-batches.md#batch-38)
- [x] **Batch 3.9 — Three browser tools: systemd unit builder, Terbilang (numbers to words), Audio trimmer ([tools.md](design/tools.md), [security-and-privacy.md](design/security-and-privacy.md) §8, [performance-and-dependencies.md](design/performance-and-dependencies.md), D30, D66)** *(owner request 2026-12-18; browser only, buildable now)* · [details](plans/done-batches.md#batch-39)
- [x] **Batch 3.10 — Photo Collage: a blank canvas to arrange, resize, trim, crop and style many photos ([batch-3.10-design.md](plans/batch-3.10-design.md) §1–§10, §12, [tools.md](design/tools.md), [security-and-privacy.md](design/security-and-privacy.md) §8, D47–D51, D72)** *(owner request 2026-12-23; browser only, buildable now; Batch 3.11 adds captions, layouts, filters and the saved draft)* · [details](plans/done-batches.md#batch-310)
- [x] **Batch 3.10.1 — Photo Collage: the flip buttons show the right icons, and resizing snaps like moving (D74, [batch-3.10-design.md](plans/batch-3.10-design.md) §5, [troubleshooting.md](design/troubleshooting.md) #21c)** *(owner report 2026-12-24; small; build it before Batch 3.11, so captions get the same snapping)* · [details](plans/done-batches.md#batch-3101)
- [ ] **Batch 3.11 — Photo Collage extras: text captions, one-click layouts, photo filters and a draft kept in this browser ([batch-3.10-design.md](plans/batch-3.10-design.md) §2, §11, §12, [security-and-privacy.md](design/security-and-privacy.md) §1, §3, D47–D49, D72)** *(after Batch 3.10.1)*
  - **Files:** `frontend/src/tools/image/photo-collage/`; `frontend/src/lib/` (the shared font catalogue and loader); `frontend/src/tools/image/text-to-image/` (uses the shared fonts, no behaviour change); `AGENTS.md` §1, this plan.
  - **Tasks:**
    - **Shared fonts (§2, D72 point 2):** the font catalogue and loader move to `lib/`; both tools use them; the fonts still load only in these two tools.
    - **Captions (§11):** simple text layers (font, size, colour, bold, alignment, outline, shadow) that move, rotate, snap, align and stack like photos; exports wait for their fonts (D49).
    - **Layouts (§11):** the templates with gap, padding and cell radius; cells filled in layer order with centred cover crops; one undo step; every photo freely editable afterwards.
    - **Filters (§11):** brightness, contrast, saturation, grayscale, sepia, blur; the same in every supported browser and at every export scale; cached so dragging stays smooth.
    - **Draft (§11, D72 point 5):** IndexedDB autosave and restore, a "saved in this browser" status, Start over, and storage that is full, blocked or corrupt handled without breaking the editor; re-encoded photos only, never the originals.
  - **Verify:**
    - **User path:** design §12 "Batch 3.11" (two captions in two fonts; layouts with 4 and 7 photos; each filter at 1× vs 3×; reload restores the collage exactly; Start over empties IndexedDB; blocked storage shows "paused"); light and dark mode, 375 px, keyboard only; Text to Image's fonts unchanged.
    - **Tests:** design §12 (the 3.11 part).
    - Eager JS unchanged; the font files load only on the two text tools; `pnpm check` green.
- [x] **Batch 3.12 — OCR: read only the areas you draw on an image (D76, D36, D38)** *(owner request 2026-12-24; small; buildable now, independent of 3.11; built 2026-12-24, Builder's Calls D77–D79, checked in `pnpm dev` and in the production build, not committed)* · [details](plans/done-batches.md#batch-312)

### Phase 4: Backend API + aaPanel MySQL 8 (`backend/`)

*Done when: server-sync tools run behind the same origin with SSRF-safe egress and Cloudflare Access, verified on the live server.*

- [x] **Batch 4.1 — Fastify 5 starter, production Docker and the `/api/` gateway** · [details](plans/done-batches.md#batch-41)
- [x] **Batch 4.2 — Prisma 7 + `tools_db` and rate limiting** · [details](plans/done-batches.md#batch-42)
- [x] **Batch 4.3 — Media Downloader (D22–D26)** · [details](plans/done-batches.md#batch-43)
- [x] **Batch 4.4 — URL Shortener: server-sync tool with public `/s/:code` redirects ([deployment.md](design/deployment.md) §9, D33)** *(built 2026-12-02)* · [details](plans/done-batches.md#batch-44)
- [x] **Batch 4.4.5 — PDF tools work through the production gateway: serve `.mjs` as JavaScript ([audit 2026-12-17](audits/2026-12-17-batch-3.6.md) finding 1, [deployment.md](design/deployment.md) §3, §6)** *(small; must land before Batch 4.5)* · [details](plans/done-batches.md#batch-445)
- [x] **Batch 4.4.6 — Missing assets are never cached long: one `Cache-Control` per response ([audit 2026-12-17](audits/2026-12-17-batch-3.6.md) finding 2, [deployment.md](design/deployment.md) §3, §6)** *(small; land before Batch 4.5 so Cloudflare and browsers never see a year-long 404 from the first deploy on)* · [details](plans/done-batches.md#batch-446)
- [ ] **Batch 4.5 — The live server check: gateway, backend, worker, CSP, real client IP, Cloudflare Access ([deployment.md](design/deployment.md) §6, §8, §9)** *(the **owner runs this on the Linux server**; an agent prepares the commands and records the results; **blocked until** Batch 4.4.6)*
  - **Files:** none expected. If a check fails, the fix goes in `deploy/`, `backend/Dockerfile` or `frontend/Dockerfile`, as its own batch.
  - **Tasks:**
    - **The Docker stack (from the Phase 1 follow-ups):** build and run the stack on a machine with a running Docker daemon and pass every [`deployment.md`](design/deployment.md) §6 check: gateway, backend, `migrate` (needs `tools_db` + `DATABASE_URL`), CSP header, real client IP from `CF-Connecting-IP`, the Cloudflare Tunnel.
    - **Media Downloader (D22–D26):** `docker compose -f deploy/docker-compose.yml --profile worker up -d --build`; worker engine versions and the §8 smoke check pass; `/api/v1/media-downloader/*` sits behind Cloudflare Access **before** `MEDIA_DOWNLOADER_ENABLED=true`.
    - **URL Shortener (D33):** `/api/v1/url-shortener/*` behind Cloudflare Access before `URL_SHORTENER_ENABLED=true`; the §9 smoke check passes (public `/s/<code>` stays open).
  - **Verify:**
    - **On the server:** every §6 / §8 / §9 command with its real output, pasted into the report. An unauthenticated request to a protected `/api/v1/*` path is refused by Access, and `/s/<code>` still redirects.
    - `docker compose -f deploy/docker-compose.yml config --quiet` exit 0 on the server.
- [ ] **Batch 4.6 — Chunked uploads and magic-byte validation ([backend-and-database.md](design/backend-and-database.md) §4, §5)** *(needs a design doc in `docs/plans/batch-4.6-design.md`, written by Claude Code and accepted by the owner, before building; it blocks Batch 4.7's upload tools and the server tools under "Later")*
  - **Files:** `shared/src/` (upload contracts), `backend/src/modules/uploads/` (new), `backend/prisma/` (a new migration if uploads are tracked in `tools_db`), `deploy/nginx.conf` (body size for the upload routes), `frontend/src/lib/` (an upload helper, if tools share one), tests, docs.
  - **Tasks:**
    - **Chunked uploads (10–20 MB chunks):** `POST /api/v1/uploads/init` and `PATCH /api/v1/uploads/:id/chunk`, each request under Cloudflare's 100 MB cap.
    - **Magic-byte validation:** the file type is decided from its bytes, never from its name or `Content-Type`.
    - **Security rules from [`backend-and-database.md`](design/backend-and-database.md) §4 hold:** UUID file names, no shell execution, no internals leaked in errors.
    - **Generic job/file flow:** generalise the Media Downloader's job, storage and token patterns ([`media-downloader.md`](design/media-downloader.md)) rather than copying them.
  - **Verify:**
    - **Through the front door** (`docker compose -f deploy/docker-compose.dev.yml up --build --watch`, `/api` on port 5173; the nginx body-size limit with the production compose file, gateway on `127.0.0.1:2222`): `curl` an upload in chunks and get the assembled file's type and size back; a file whose bytes don't match its claimed type is refused with an RFC 9457 problem and a `code`.
    - **Tests:** out-of-order, repeated, missing and oversized chunks; an unknown upload id; wrong magic bytes; an upload abandoned mid-way is cleaned up.
    - `pnpm check` green.
- [ ] **Batch 4.7 — Fast server-sync tools: `sharp` batch images, `qpdf`, an HTTP header / DNS / SSL inspector ([backend-and-database.md](design/backend-and-database.md), [security-and-privacy.md](design/security-and-privacy.md))** *(the inspector can go first; `sharp` and `qpdf` are blocked until Batch 4.6)*
  - **Files:** `backend/src/modules/<tool>/`, `shared/src/<tool>.ts`, `frontend/src/tools/<category>/<slug>/` (one folder per tool), tests, docs.
  - **Tasks:**
    - **Inspector:** SSRF-safe; reuses `infra/net-guard` and the egress proxy rather than a new fetch path.
    - **`sharp` batch images and `qpdf`:** run on uploads from Batch 4.6.
    - **Each tool page** follows the tool contract ([`tools.md`](design/tools.md)), `executionMode: 'server-sync'`, and talks to the API through `apiFetch`.
  - **Verify:**
    - **User path:** open `/tools/<slug>` in the dev compose stack, run the tool, see the result; refused targets (private IPs, `localhost`, this site's hosts) show a clear error; light and dark mode; a narrow viewport.
    - `frontend/dist/assets/<slug>-*.js` exists for each tool; `pnpm check` green.
- [x] **Batch 4.8 — Short links open a preview page first: where it goes, what it is, and warnings, before the visitor continues ([batch-4.8-design.md](plans/batch-4.8-design.md), [deployment.md](design/deployment.md) §9, D27, D33, D41, D52)** *(owner request 2026-12-17; buildable now, live after Batch 4.5 like the rest of the shortener)* · [details](plans/done-batches.md#batch-48)
- [x] **Batch 4.9 — Short-link previews show a screenshot of the destination, taken by an isolated headless browser ([batch-4.9-design.md](plans/batch-4.9-design.md), [deployment.md](design/deployment.md) §4, §8, §9, D23, D52, D55)** *(build after the Batch 4.8 image-retry fix; live after Batch 4.5, needs the worker profile on the server; security-sensitive)*
  - **Files:** `backend/src/modules/url-shortener/` (enqueue, `/s/:code/screenshot`, page image order), a screenshot job in the worker (`backend/src/worker.ts` + a module), `backend/src/infra/egress-proxy.ts` (listening on the browser network, if needed), `backend/src/config/env.ts`, `backend/Dockerfile` (a browser target) or a new Dockerfile, `deploy/docker-compose.yml` + `deploy/docker-compose.dev.yml` (browser service, `browser_net`), `backend/package.json` (a browser driver), tests; `docs/design/deployment.md` §4, §8, §9, `docs/design/security-and-privacy.md`, `docs/design/workflow.md` (maintenance cadence).
  - **Tasks:**
    - **Isolation (design §3, all eight rows):** a separate browser container with no secrets, only on an internal network, every request through the egress proxy, WebRTC off, a secret-protected control channel only the worker uses, a fresh context per job, recycling, hard time limits, the sandbox decision recorded.
    - **Jobs (design §2):** enqueue on creation and on stale or missing visits, one job per destination, hourly and queue caps, results in Redis with TTLs; nothing for blocked or non-HTML destinations; `URL_SHORTENER_SCREENSHOTS_ENABLED` off by default and the 4.8 behaviour unchanged when off.
    - **Usable screenshots (design §4):** the challenge heuristic and blank-page check; challenge shots stored but not shown.
    - **Page (design §5):** `/s/:code/screenshot`; the screenshot first, then the destination's own preview image; caption with the age; unfurls keep the site's own `og:image`.
    - **Ops:** Compose under the `worker` profile (prod and dev); image size and memory reported; the monthly browser rebuild in the maintenance cadence.
  - **Verify:**
    - **User path (dev compose stack with the worker profile):** create a link to a real page without an `og:image`; the next visit to `/s/<code>` shows its screenshot with the caption; a page with a bot challenge falls back to its preview image; the flag off behaves like 4.8.
    - **Isolation evidence:** the design §7 scripted check from inside the browser container (Redis, MySQL, backend, gateway unreachable; only the proxy reachable; no `.env`), and the fixture page's private-address requests refused in the proxy log.
    - **Tests:** design §7; `pnpm check` green; both Compose files validate with and without `--profile worker`.
- [ ] **Batch 4.9.1 — The screenshot browser can't reach the host: `browser_net` without a host address ([deployment.md](design/deployment.md) §4, §9, D55, D65)** *(small, security; found on the server 2026-12-18: `browser-net-gateway 10.89.250.1:80 REACHABLE`, 27/28 checks; the owner may run a firewall stopgap meanwhile)*
  - **Files:** `deploy/docker-compose.yml`, `deploy/docker-compose.dev.yml`, `deploy/check-browser-isolation.sh`, `docs/design/deployment.md` §4 and §9, `docs/design/security-and-privacy.md` (the browser paragraph).
  - **Tasks:**
    - **Network (D65):** `browser_net` stays `internal: true` with its fixed subnet and gains `com.docker.network.bridge.gateway_mode_ipv4: isolated` in both Compose files; worker ↔ browser and the egress proxy keep working.
    - **Check script (D65):** the gateway test covers ports 22, 80, 2222 and 3306, and the script fails if `browser_net` has a gateway address at all (read it from `docker network inspect`).
    - **Docs:** `deployment.md` §4 states the requirement (Docker Engine 28+) and why `internal: true` alone isn't enough on Linux; §9 gives the server steps to recreate the network, and the firewall stopgap for an older Engine.
  - **Verify:**
    - **Dev stack (Docker Desktop):** `--profile worker` up; `docker network inspect tools-dev_browser_net` shows no gateway; the isolation check passes all checks; a new short link still gets its screenshot.
    - Both Compose files validate with and without `--profile worker`; `shellcheck deploy/check-browser-isolation.sh` clean; `pnpm check` green.
    - **On the server (owner):** after recreating the network, `sh deploy/check-browser-isolation.sh` passes every check (paste into Batch 4.5).

### Platform follow-ups (any phase)

- [ ] **Batch P.1 — Eager JS back under the 220 kB budget ([performance-and-dependencies.md](design/performance-and-dependencies.md) §1–§3, D6)** *(the budget has been over since `0551b27`, and each new tool adds about 0.3 kB)*
  - **Files:** `frontend/vite.config.ts`, `frontend/src/registry/`, `frontend/src/components/catalog/`, `frontend/src/components/tool-kit/` (whatever the measurement points to), `docs/design/performance-and-dependencies.md` (the new baseline).
  - **Tasks:**
    - **Find what is eager:** the shared `FavoriteButton-*.js` (32.2 kB) and `preload-helper-*.js` (9.8 kB) chunks are loaded with the page; find out why and move tool-only code out of them.
    - **Keep the budget at 100+ tools:** if the metas themselves are the cost, split tool metadata so the dashboard budget holds (§1 follow-up). Zero-touch registration and the `meta.ts` rule still hold.
    - **No broad `codeSplitting` groups** (D6, `AGENTS.md` §7).
  - **Verify:**
    - Eager JS measured as in [`performance-and-dependencies.md`](design/performance-and-dependencies.md) §3 (sum of gzip sizes of the JS referenced by `dist/index.html`): **≤ 220 kB** with all 87 tools; before and after numbers in the report and in the §1 table.
    - **User path:** the dashboard, a category page, search (`Ctrl+K`), favourites and three tools from different categories still work in light and dark mode and on a narrow viewport.
    - `pnpm check` green.
- [ ] **Batch P.2 — A `RuleTester` suite for `eslint-rules/tool-boundaries.js` ([testing.md](design/testing.md) §8)**
  - **Files:** `eslint-rules/tool-boundaries.test.js` (or `.ts`), the root test wiring, `docs/design/testing.md` §8.
  - **Tasks:** every rule the boundary rule enforces (cross-tool imports, app code importing tools, `meta.ts` imports, `logic.ts` purity) has a valid and an invalid case, replacing the manual check in §8.
  - **Verify:** the suite fails when a rule is broken on purpose (show it once), `pnpm check` green.
- [ ] **Batch P.3 — URL search params for tool options ([recipes.md](design/recipes.md) §8)** *(for bookmarkable configurations)*
  - **Files:** `frontend/src/lib/` (a shared helper, if one is needed), the tools that adopt it (their own folders only), tests.
  - **Tasks:** shareable options follow the §8 pattern (golden rule 6: options in the URL, data never); which tools adopt it first is the owner's call.
  - **Verify:** open a tool, change options, reload and copy the URL into a new tab: same options; a malformed or unknown param falls back to the default without an error; `pnpm check` green.
- [ ] **Batch P.4 — `pnpm check` passes reliably: fix the flaky app-shell tests ([testing.md](design/testing.md))** *(small; found 2026-12-17: `pnpm check` failed twice in a row on these two tests, while `app.test.tsx` alone (9/9) and the frontend suite alone (1007/1007) passed)*
  - **Files:** `frontend/src/app/app.test.tsx`; `docs/design/testing.md` (one rule for lazy-route tests).
  - **Tasks:**
    - **The two flaky tests:** "lazy-loads a tool by slug and records it as recently used" and "runs tool logic end-to-end (invalid JSON shows a located error)" no longer fail when the machine is loaded. Both give up at about 1.1 s, testing-library's default 1000 ms `findBy` wait, while the lazy `json-formatter` chunk (and, in the second test, the lazy `CodeEditor` behind the `Input` label) is still loading.
    - **Same assertions:** the tests check exactly what they check today. No `skip`, no `retry`, no mocking of the lazy import, no weaker query (golden rule 10). A longer wait on the lazy-load lookups is the expected fix; if the cause turns out to be something else (for example the label rendering before its control), fix that and say so in the report.
    - **Other lazy-route lookups in the file** (tool pages, `findBy*` after `renderApp('/tools/…')`) get the same treatment, so the next one doesn't flake.
    - **`testing.md`:** one line saying that tests which wait for a lazy tool route use an explicit, longer `findBy` timeout, and why.
  - **Verify:**
    - **Tests:** `pnpm check` green **three runs in a row** from the repo root (paste the frontend `Tests` line of each); `app.test.tsx` still 9/9 alone.
    - **Failure still caught:** break the JSON Formatter heading or the trailing-comma message on purpose once and show that the test still fails, then revert.
    - No file outside the two listed changed.
- [ ] **Batch P.5 — Every green push to `main` deploys itself, with automatic rollback ([batch-p.5-design.md](plans/batch-p.5-design.md), [deployment.md](design/deployment.md) §10, D13, D41)** *(**Group A done 2026-12-17** (repo files, D42–D44); **Group B open: the owner, on the server**, from `deployment.md` §10; blocked until Batch 4.5 and Batch P.4 for the live run)*
  - **Files:** Group A: `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `deploy/deploy.sh`, `deploy/runner-guard.sh`, `docs/design/deployment.md` (new §10), `docs/design/workflow.md` §4–§5, `docs/design/backend-and-database.md` (migration rule). Group B: none in the repo.
  - **Tasks:**
    - **Group A, deploy workflow (design §5):** runs only after a successful CI push run on `main`, or by hand on `main`; on the `rhea-deploy` self-hosted runner; queued, never cancelled; no third-party actions, no permissions, no secrets.
    - **Group A, `deploy.sh` (design §4):** deploys one `main` commit in `/opt/rhea`, waits for health, runs the post-deploy checks, rolls back to the last good commit on failure; dry-run mode; `shellcheck` clean.
    - **Group A, the runner guard (design §3, guard 3):** the job-started hook refuses every job except `deploy.yml@refs/heads/main` from this repo.
    - **Group A, CI hardening (design §6):** least permissions, concurrency, caches, actions pinned to shas, `shellcheck` + `actionlint`.
    - **Group A, docs:** `deployment.md` §10 has the Group B commands, manual rollback and how to pause deploys; migrations must stay backward-compatible with the previous release (D41).
    - **Group B (the owner):** the `rhea-deploy` user, `/opt/rhea`, the runner service with the hook, the `production` environment rule and the fork-approval setting (design §8).
  - **Verify:**
    - **Group A:** design §7 Verify: lint clean, the dry-run cases, a real deploy plus a forced rollback on Docker Desktop (or "needs Docker"), the guard's allow/refuse table; `pnpm check` green.
    - **User path (Group B):** push a docs-only commit to `main`; within minutes the deploy run is green, its summary names that sha, and `https://tools.yudistira.dev` serves it. A test job from another branch naming the label is refused by the guard.

## Later (planned, not scheduled)

Kept as to-dos at the owner's request (2026-12-01): **build only when asked.** Each becomes a full batch above when the owner picks it.

**Phase 5: Heavy processing & BullMQ workers** (as written in the old roadmap; the worker profile already exists for the Media Downloader):
- Enable the `worker` profile (`redis:7-alpine` + BullMQ worker + `/data/tmp` volume + 15-min TTL cleanup).
- SSE job progress (`GET /api/v1/jobs/:id/events`), Cloudflare Access protection.
- Tools: PDF compressor (Ghostscript), PDF → image (Poppler), image → PDF, OCR (Tesseract),
  video/audio converter (FFmpeg). (Media downloader backend: done, see Phase 4.)

**Phase 6: AI & advanced:**
- Proxied LLM utilities, optional passkey/OAuth sync, optional hardware transcode passthrough (`/dev/dri`).

**The rest of the 2026-12-01 backlog.** Confirm scope with the owner before building; re-check licenses and bundle budgets ([`performance-and-dependencies.md`](design/performance-and-dependencies.md)) for anything with a model or WASM engine.

*Heavy / model-based (decide browser vs server per tool):*
- [ ] `background-remover` · image — browser ONNX/WebGPU segmentation model (large, lazy-loaded, check license — some popular packages are AGPL) or a `worker` job (rembg). Prefer browser for privacy if size is acceptable.
- [ ] `image-upscaler` · image — Real-ESRGAN-class model via ONNX Runtime Web/WebGPU (slow on CPU, large model) or a `worker` job; cap input size.
- [ ] `ocr` searchable-PDF output · pdf — writing an OCR text layer back into the PDF (`ocrmypdf`, `server-async` worker job). Text extraction from images and PDFs moved to Batch 3.6 (D36). Overlaps the Phase 5 "OCR (Tesseract)" item.

*Server tools (`executionMode: 'server-async'`, reuse the BullMQ worker + storage + job API from [`media-downloader.md`](design/media-downloader.md)):*
- [ ] `pdf-to-docx` · pdf — LibreOffice headless or `pdf2docx` (Python) in the worker image; set expectations about layout fidelity. Needs chunked uploads (Phase 4).
- [ ] `docx-to-pdf` · pdf — LibreOffice headless (`soffice --headless --convert-to pdf`) in the worker, no network, per-job temp profile. Needs uploads + magic-byte validation.
- [ ] `pdf-compressor` server upgrade · pdf — Ghostscript `-dSAFER` presets (screen/ebook/printer) in the worker (already listed under Phase 5). The browser version is Batch 3.8 (D60); this would add better results on text-heavy PDFs.

*Server tools with persistent data (`executionMode: 'server-sync'`, new DB tables + public routes):*
- [ ] `temporary-file-storage` · productivity — upload (chunked, Cloudflare 100 MB per-request cap), get an unguessable share link with expiry (1 h – 7 d), optional password and download limit, auto-delete on expiry. Always serve as `Content-Disposition: attachment` + `nosniff` (never inline HTML/SVG), storage quota, no indexing. Abuse risk (malware/illegal file hosting) — creation behind Cloudflare Access; consider ClamAV scanning in the worker. Reuses `MediaStorage` (S3-ready) and the job/token patterns.

Shared prerequisite for the server tools: chunked uploads + magic-byte validation (Batch 4.6),
a generic job/file flow (generalise the Media Downloader job API rather than copying it), and the
worker image growing LibreOffice/Ghostscript (watch image size; consider a separate worker target).

**Smaller ideas:**
- Optional: consider `zod/mini` in the shell if the entry chunk size matters (currently ~103 KB gzip; budgets in `docs/design/performance-and-dependencies.md` §2).
- URL Shortener: optional purge of long-expired rows (D33).

## 5. Archive

Finished batches, in full: [`docs/plans/done-batches.md`](plans/done-batches.md). Designs for risky batches: `docs/plans/<batch>-design.md`. Never edit archived text; record corrections in a D-entry or a new batch.
