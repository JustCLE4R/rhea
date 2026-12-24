# Rhea — Decisions log

Settled decisions and their reasons. **Don't reverse one without the owner's explicit approval.**
If a change is approved, add a new entry that supersedes the old one, and keep the history.
Owner decisions, and every Builder's Call that changes behaviour, get the next number.

- **D1–D33** keep the format they were written in: decision · why · implications ("Format: decision · why · implications. Dates are when the decision was made."). In them, "the user" means the owner.
- **From D34 on,** entries use **Context / Decision / Rationale**, as in Vanth.
- Numbers are stable: code, commits and docs cite them (`D28`). Never renumber.

---

## D1 — Static SPA (Vite + React), no SSR (spec)
**Why:** tools work on ephemeral client-side input; SSR adds RAM/complexity on a home server for no
benefit. **Implies:** no Next.js/Remix; backend features arrive as a separate API (Phase 4).

## D2 — Repo layout: standard pnpm monorepo with top-level `frontend/`, `shared/`, `backend/` (2026-11-28, user decision)
**Why:** the user wanted frontend and backend clearly separated at the top level, with everything
shared or repo-wide at the root "like a normal monorepo". **History:** started as `apps/web` →
renamed to `frontend/` → briefly made fully standalone (no root package) → user asked to move shared
things back → current layout. **Implies:** root holds `package.json` (generic `pnpm -r` scripts),
the lockfile, `tsconfig.base.json`, `eslint.config.js`, `eslint-rules/`, `scripts/`, `.vscode/`;
packages hold only their own build/dev/test config. Don't reintroduce `apps/*` or per-package
lockfiles/ESLint configs.

## D3 — Package names `@rhea/frontend`, `@rhea/shared` (later `@rhea/backend`) (2026-11-28)
**Why:** one consistent scope. **Implies:** use `pnpm --filter @rhea/<name>`.

## D4 — `@rhea/shared` ships TypeScript source, no build step (2026-11-28)
**Why:** simplest setup; Vite and `tsc` compile it as part of the consumer. **Implies:**
`exports: "./src/index.ts"`; only syntax every consumer can compile; zod is the only dependency
(one deduped copy).

## D5 — TypeScript pinned to `~6.0.3` (2026-11-28)
**Why:** typescript-eslint 8.x requires `<6.1` (TS 7 was available but incompatible).
**Implies:** no `baseUrl` (deprecated in 6.0); revisit when typescript-eslint supports 7.

## D6 — Vite 8 (Rolldown) with only `vendor-react` + `vendor-router` manual groups (2026-11-28)
**Why:** a broader `vendor-ui` group was eagerly preloaded and contained tool-only Radix
Slider/Select/Tabs, which violates "the dashboard never downloads tool code". Rolldown's default
splitting keeps tool-only deps in lazy shared chunks. Measured eager JS dropped ~207 → ~197 KB gzip.
**Implies:** add groups only for always-loaded shell libraries (`docs/design/troubleshooting.md` §11).

## D7 — Tailwind v4 configured in CSS; shadcn/ui new-york + zinc (spec + 2026-11-28)
**Implies:** no `tailwind.config.js`; tokens in `frontend/src/index.css`; added `--success` and
`--warning` tokens; sonner is themed from our store (no `next-themes`).

## D8 — Code-based TanStack Router with one generic `/tools/$slug` route (spec)
**Why:** zero-touch registration; no per-tool route edits. **Implies:** tools are resolved at
runtime from the registry; `createAppRouter({ history })` exists for tests.

## D9 — Custom ESLint rule `local/tool-boundaries` (2026-11-28)
**Why:** `no-restricted-imports` can't resolve relative paths per tool folder, enforce the
`meta.ts` allowlist, or keep `logic.ts` pure. **Implies:** the rule takes `{ srcDir }`; it's still
backed by a `no-restricted-imports` ban on `@/tools/*`; tested by planting violations (no
RuleTester suite yet; adding one would be welcome).

## D10 — Zustand only for shell preferences; Zod-validated persistence (spec + 2026-11-28)
**Implies:** key `tools-preferences`, `version: 1`, custom `merge` ignores corrupt data,
export format `{ format: 'tools-preferences', version: 1, … }`, import ≤256 KB.

## D11 — Product name "Rhea" & domain `tools.yudistira.dev` (2026-11-28, updated 2026-11-29)
**Why:** taken from the repository folder name; production hostname reserved at `tools.yudistira.dev`. **Implies:**
centralised in `SITE_NAME` + `index.html` `<title>`; easy to change (`docs/design/recipes.md` §11).

## D12 — Starter-tool behaviours (2026-11-28)
- **json-formatter:** own strict JSON scanner for error locations (engines disagree; Safari has no
  positions). `sortKeys` uses `Object.fromEntries` so `"__proto__"` stays an own key. BOM stripped.
- **base64-codec:** UTF-8 via `TextEncoder`/`TextDecoder(fatal)`. Decoding is lenient (accepts
  URL-safe, unpadded, whitespace) and rejects bad characters/padding with clear messages. URL-safe /
  omit-padding toggles apply to encoding only.
- **password-generator:** `crypto.getRandomValues` + rejection sampling; at least one character from
  each enabled set, then Fisher–Yates shuffle. The symbol set excludes quotes, backslash and backtick
  (shell-friendly). Ambiguous set is exactly `0O1lI`. Strength thresholds: <30 very weak, <45 weak,
  <60 fair, <80 strong, otherwise very strong (bits = length × log2(pool)).

## D13 — Docker: repo-root build context, nginx config mounted (not baked), hardened container (2026-11-28)
**Why:** the frontend needs `shared/`; the gateway config is infrastructure that will gain the
`/api/` proxy and should be editable without rebuilding. **Implies:** `node:24-alpine` builder,
`nginx:stable-alpine` runtime, healthcheck in compose (`/healthz`), `read_only` + tmpfs,
`no-new-privileges`, loopback-only port.

## D14 — nginx: headers repeated per location; missing assets 404 (2026-11-28)
**Why:** `add_header` inheritance gotcha; stale-chunk requests must not receive HTML.

## D15 — No Content-Security-Policy yet (2026-11-28)
**Why:** the inline theme script needs a hash/nonce. Tracked as a follow-up in `docs/plan.md`.

## D16 — No web fonts; system font fallbacks (2026-11-28)
**Why:** zero network cost and no FOUT for a personal tool.

## D17 — Tool-kit has no barrel file (2026-11-28)
**Why:** explicit per-file imports keep tool chunks minimal and dependencies obvious.

## D18 — `.vscode/` settings are committed (2026-11-28)
**Why:** force the workspace TypeScript version (6.0.3) and the root ESLint flat config in the editor;
prevents phantom editor errors (`docs/design/troubleshooting.md` §2).

## D19 — Toolchain versions at Phase 1 (2026-11-28)
pnpm 12.23, Node ≥22 (dev on 24), React 19.3, Vite 8.4, Vitest 5.1, Tailwind 4.3, TanStack Router 1.170,
Zustand 5.1, Zod 4.6, ESLint 10.15, typescript-eslint 8.74, eslint-plugin-react-hooks 7.1, jsdom 31,
jest-dom 8. Upgrade deliberately; re-run `pnpm check` and the bundle checks in `docs/design/frontend.md` §7.

## D20 — Category-grouped tool folders (`frontend/src/tools/<category>/<slug>/`) (2026-11-29, user decision)
**Why:** once the platform passed 40+ tools, a flat `frontend/src/tools/<slug>/` directory became
cluttered and slow to browse when looking for a tool to update. Grouping tools inside category
subfolders (`developer/`, `generators/`, `image/`, `productivity/`, …) keeps the workspace tidy as
Rhea scales past 100 tools. **Implies:** `registry/index.ts` globs `../tools/*/*/meta.ts`;
`registry/index.test.ts` enforces that every tool's parent directory matches `toolMeta.category`;
`eslint-rules/tool-boundaries.js` isolates `<category>/<slug>` from both sibling and cross-category
tools; `scripts/create-tool.mjs` writes to `frontend/src/tools/<category>/<slug>/` while still
enforcing globally unique slugs; public URLs remain `/tools/<slug>` so bookmarks, favorites, and
recent history never break.

## D21 — Heavy PDF engines (`pdf-lib`, `pdfjs-dist`) loaded strictly on demand (2026-11-29)
**Why:** `pdf-lib` (~178 KB gzip) and `pdfjs-dist` (~134 KB gzip + local worker) both exceed the
100 KB gzip heavy-library threshold (`docs/design/performance-and-dependencies.md` §2). **Implies:** PDF tools import `pdf-lib` (and `jszip`)
only via dynamic `await import(...)` inside async processing functions rather than top-level static
imports, keeping each PDF tool's initial UI chunk at ~3–6 KB gzip; `pdfjs-dist` is loaded strictly on
demand inside `@/lib/pdf-thumbnails` (for live PDF page/cover previews) and
`frontend/src/tools/pdf/pdf-to-image/render.ts` using a locally bundled Vite worker
(`new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)`) with zero external CDN requests
and zero eager bundle cost.

## D22 — Media Downloader: yt-dlp subprocess + BullMQ/Redis worker + Prisma/MySQL (2026-12-01, user decision)
**Why:** the user chose the spec's distributed design (`docs/design/backend-and-database.md` §1/§3) over an in-process queue, and to
bootstrap Prisma 7 + `tools_db` now. yt-dlp has unmatched site coverage and structured JSON output;
Node wrappers lag releases, so yt-dlp is spawned directly. **Implies:** API (`dist/server.js`) stays
binary-free; the `worker` container (`dist/worker.js`) owns yt-dlp/ffmpeg/Deno; inspection is a short
BullMQ job the API awaits; downloads are BullMQ jobs keyed by the DB id with no automatic retries;
inspections live in Redis (no metadata table); `migrate` runs `prisma migrate deploy` before the API.
Full reference: `docs/design/media-downloader.md`.

## D23 — SSRF enforcement via an in-process egress proxy (2026-12-01)
**Why:** pre-validating the submitted URL cannot cover yt-dlp's own redirects, CDN hosts or DNS
rebinding. **Implies:** yt-dlp always runs with `--proxy` to a loopback proxy in the worker that
resolves, vets (public IPs, allowlisted ports) and connects to the exact vetted IP;
`--downloader native` keeps ffmpeg off the network; the generic extractor is disabled.

## D24 — Worker image on Debian slim with pinned pip yt-dlp + official Deno binary (2026-12-01, user chose Deno)
**Why:** YouTube needs an external JS runtime since yt-dlp 2025.11; Deno is yt-dlp's sandboxed default
and ships glibc binaries. **Implies:** `backend/Dockerfile` targets `runner` (Alpine API), `worker`
(`node:24-trixie-slim`), `migrate`; versions pinned by `YTDLP_VERSION`/`DENO_VERSION` build args.

## D25 — Per-job bearer tokens instead of accounts (2026-12-01)
**Why:** Rhea has no authentication. **Implies:** job ids are UUIDs plus a 256-bit token returned once
(SHA-256 stored); unknown id and wrong token are both 404; Cloudflare Access is the outer gate; no
"list my jobs" endpoint until accounts exist.

## D26 — nginx trusts `CF-Connecting-IP` and overwrites `X-Forwarded-For` (2026-12-01)
**Why:** behind cloudflared + the Docker bridge every request had the same `$remote_addr`, which would
turn per-IP limits into one global limit, and appending to client-supplied `X-Forwarded-For` let
clients spoof their IP to Fastify (`trustProxy: true`). **Implies:** `set_real_ip_from` loopback +
`172.16.0.0/12`, `real_ip_header CF-Connecting-IP`, `proxy_set_header X-Forwarded-For $remote_addr`.

## D27 — Thumbnails via a same-origin, SSRF-safe proxy instead of relaxing the CSP (2026-12-01)
**Why:** the user wanted real thumbnails; allowing remote `img-src` would weaken the CSP and send every
visitor's IP to platform CDNs. **Implies:** `GET /api/v1/media-downloader/thumbnails/:mediaId` in the API
fetches only the yt-dlp-reported URL of a cached inspection through `infra/safe-fetch.ts` (pinned vetted
IP, re-validated redirects, size cap, image sniffing); the CSP stays `img-src 'self' data: blob:`.

## D28 — Sandbox pages with their own CSP for code execution and cross-origin requests (2026-12-02)
**Why:** the app CSP (`script-src 'self'`, `connect-src 'self'`) correctly blocks inline/eval code and requests to other
origins, which the JavaScript/TypeScript playgrounds and the API Request Builder need. Relaxing the app CSP would weaken
every page. **Implies:** static pages `frontend/public/sandbox/js-runner.{html,js}` and `http-client.{html,js}` are loaded
via `useSandboxFrame` in `<iframe sandbox="allow-scripts">` (opaque origin; never add `allow-same-origin`). nginx gives
each page its own CSP: js-runner has `connect-src 'none'`, no eval, user code runs in a blob: Worker (killable on
timeout); http-client may `connect-src http: https:` and sends no cookies/referrer. `$http_host` is listed beside
`'self'` because `'self'` may not match for opaque-origin documents. The app CSP is unchanged.

## D29 — New frontend dependencies, all loaded on demand (2026-12-02)
`@dagrejs/dagre` (MIT, ER-diagram layout, own chunk), `sucrase` (MIT, TypeScript → JavaScript in the browser, ~45 kB gzip
chunk; strips types without type-checking), `imagetracerjs` (Unlicense, raster → SVG tracing inside a Web Worker; local
`imagetracerjs.d.ts` since it ships no types). None is reachable from the eager bundle.

## D30 — Shared DDL parser in `@/lib/sql-ddl` and three more CodeEditor languages (2026-12-02)
**Why:** the SQL→Entity generator and the Schema Visualizer both parse `CREATE TABLE`, and tools may not import each other.
**Implies:** `frontend/src/lib/sql-ddl.ts` (pure, tested; MySQL/PostgreSQL/SQLite/SQL Server subset, never throws) is
the single parser. `CodeLanguage` gained `java`, `csharp` and `prisma`, implemented as zero-dependency stream tokenizers
(`components/tool-kit/languages/clike.ts`, `prisma.ts`) like TOML/CSV/env. `useJsRunner` + `ConsoleOutput`
(`tool-kit/JsRunner.tsx`) and `@/lib/sandbox-console` serve the playground(s) (see D31).

## D31 — TypeScript Playground removed (2026-12-02, user decision)
**Why:** the user asked to remove it from the catalog. **Implies:** `frontend/src/tools/developer/typescript-playground/`
and the `sucrase` dependency are gone (supersedes the sucrase part of D29). The shared sandbox runner (`useJsRunner`,
`/sandbox/js-runner.*`) stays for the JavaScript Playground. Saved favorites/recents pointing at `typescript-playground`
are dropped silently by `resolveToolIds`; the old URL shows the normal Not Found page. Don't re-add without asking.

## D32 — Docker dev stack with hot reload replaces the local override (2026-12-02, user request)
**Why:** the user wanted one Docker command for local work with hot reload for frontend and backend, instead of
rebuilding production images (`docker-compose.local.yml`, now deleted). **Implies:** `deploy/docker-compose.dev.yml` +
`deploy/dev.Dockerfile` + the `worker-dev` target in `backend/Dockerfile` (built on the shared `media-tools` stage, so
dev and prod run the same yt-dlp/ffmpeg/Deno). Hot reload uses Compose Watch (`sync`, `sync+restart`, `rebuild`),
not bind mounts: no Windows file-event or `node_modules` platform problems. **Dev-only port exception:** Vite
publishes `127.0.0.1:5173` (loopback only); backend, worker, MySQL and Redis publish nothing. The "only the gateway
publishes a host port" rule still holds for `deploy/docker-compose.yml`. Dev images run as root and use dummy
credentials; never deploy them.

## D33 — URL Shortener: server-sync tool with public `/s/:code` redirects (2026-12-02, user request)
**Why:** short links need a server-side redirect that works for anyone, so this is Rhea's first
`server-sync` tool with persistent data. **Implies:**
- **Routing:** redirects live at `/s/:code` (Fastify root route + nginx `location /s/` + Vite dev proxy `/s/`),
  never under `/tools/*`, `/category/*`, `/sandbox/*` or `/api/*`. Management is `/api/v1/url-shortener/*`.
- **Responses:** `302` with `Referrer-Policy: no-referrer`, `Cache-Control: no-store` (deletions/expiry take effect
  immediately) and `X-Robots-Tag: noindex`; expired → `410 LINK_EXPIRED`, unknown/deleted → `404`. Browsers
  (`Accept: text/html`) get a themed, self-contained HTML page for 404/410/429/503/500
  (`url-shortener/error-page.ts`, follows the saved light/dark theme); API clients keep problem+json. The page
  is allowed by its own CSP with SHA-256 hashes of its one inline style + theme script (no `unsafe-inline`),
  sent by the backend on every `/s/*` response, so nginx must **not** add a CSP in `location /s/`.
- **Data:** `short_links` (Prisma 7, `tools_db`), codes stored lowercase (case-insensitive; avoids MySQL `_ci`
  collation surprises), clicks incremented with an atomic SQL `increment`. No accounts: a one-time owner token
  (24 random bytes) is returned once and stored only as SHA-256; wrong token and unknown code are both 404.
- **Abuse controls:** creation/management behind Cloudflare Access (infra, `docs/design/deployment.md` §9) + per-IP rate limits
  (create/manage/redirect) + owner deletion; `clientKey` = SHA-256 of the creator IP for investigations.
- **Targets:** http(s) only, no credentials, default ports only, public DNS answers only (reuses
  `infra/net-guard`), and no `/s/` URLs on this site's hosts (percent-decoded) to prevent redirect loops.
- **Rate limiter:** `@fastify/rate-limit` is now registered once in `buildApp` for any module that needs it,
  with a generic `RATE_LIMITED` problem; `rateLimitRedis` moved to the top level of `AppDependencies`.

## D34 — Docs follow the Vanth layout (2026-12-17, owner decision)
- **Context:** the agent docs were 17 numbered files in `docs/agent/` (`01-architecture.md` … `17-media-downloader.md`), cited as "`05` §8". The roadmap mixed finished checklists with the backlog, and the current state was repeated in `AGENTS.md` §1, `.agents/rules/rhea-memory.md` and `.agents/HANDOFF.md`, which drifted apart (the handoff still said 72 tools when there were 87). The owner asked for the layout of the Vanth repo (`C:\Project\vanth`).
- **Decision:**
  1. Specs and references live in `docs/design/`, without number prefixes, indexed by `docs/design/README.md` (rules that apply everywhere, a file table, the glossary). Each file keeps its own section numbers; cite them as `deployment.md` §8.
  2. `docs/plan.md` is the batch plan (Files / Tasks / Verify; one line per finished batch, the most recent in full). Finished batches move to `docs/plans/done-batches.md`; risky batches get `docs/plans/<batch>-design.md`.
  3. Decisions live in `docs/decisions.md`, known issues in `docs/known-issues.md`, audits in `docs/audits/<date>-<topic>.md` (plus the other agent's `.review.md`). `docs/notes.md` is the owner's scratchpad.
  4. The process skills `rhea-batch`, `rhea-plan` and `rhea-audit` join the domain skills, in both `.claude/skills/` and `.agents/skills/`.
  5. Roles: Claude Code plans, audits and owns the docs (`plan.md`, `decisions.md`, `known-issues.md`, `docs/design/`, `AGENTS.md`). The building agent writes code and tests and, when it builds a batch, keeps the record (plan ticks, `AGENTS.md` §1, D-entries for its own Builder's Calls). The owner answers questions and says "next".
  6. `AGENTS.md` §1 is the only place for the current state. `.agents/rules/rhea-memory.md` keeps the owner's preferences and environment gotchas, plus pointers. `.agents/HANDOFF.md` and the phase prompts (`docs/prompts/START-PHASE-*.md`) are removed (git keeps them); `docs/prompts/ADD-NEW-TOOL.md` became the one-tool build template in `rhea-audit`.
  7. Docs call the user "the owner". Commit attribution is unchanged.
- **Rationale:** one home per fact stops the state drifting between files; numbered file names made every rename a repo-wide edit; the batch format makes "done" checkable on the real user path.

## D35 — A Content-Security-Policy is active; supersedes D15 (2026-12-17, recorded during the docs alignment)
- **Context:** D15 (2026-11-28) said "No Content-Security-Policy yet". Batch 1.2 (`docs/plans/done-batches.md`) added one, and D28 added per-page policies, but no entry recorded that D15 no longer holds.
- **Decision:** `deploy/nginx.conf` sends a CSP on every app response: `script-src 'self'` plus the SHA-256 hash of the inline theme script in `frontend/index.html` (no `unsafe-inline` for scripts), `img-src 'self' data: blob:` (D27), `connect-src 'self' data: blob:`, `object-src 'none'`, `frame-ancestors 'self'`. The `/sandbox/*` pages get their own stricter policies (D28). The backend sets its own CSP on the `/s/*` 404/410 page (D33). Changing the inline theme script means recomputing the hash (command at the top of `deploy/nginx.conf`) and updating every `add_header Content-Security-Policy` line.
- **Rationale:** records what runs; D15 stays as history.

## D36 — OCR runs in the browser with self-hosted tesseract.js, for images and PDFs (2026-12-17, owner decision)
- **Context:** the owner picked the backlog `ocr` item, to be used mostly on screenshots and scans of code and scripts (bash, JavaScript, …) as well as ordinary text. tesseract.js loads its worker, WASM core and language data from a CDN by default, and its core needs `'wasm-unsafe-eval'`, which the app CSP (D35) does not allow.
- **Decision:**
  1. One browser tool, slug `ocr`, category `image`, `executionMode: 'browser'`, covering images **and PDFs**. PDF pages are rendered in the browser with the existing `pdfjs-dist` setup (`@/lib/pdf-thumbnails`); a page that already has a text layer can use it instead of OCR. Nothing is uploaded.
  2. Languages: English and Indonesian. A **code mode** preserves indentation and line breaks, skips dictionary "corrections", and shows the result in `CodeEditor` with a language picker (`plain` for shell and other unsupported languages).
  3. No CDN: the worker, the WASM core and the `eng` / `ind` data are served from the site under `/ocr/`, copied into `dist/ocr/` at build time from lockfile-pinned npm packages. No binaries in git.
  4. Only `/ocr/` gets `'wasm-unsafe-eval'`, through its own `location /ocr/` CSP in `deploy/nginx.conf`; the worker is created from its same-origin URL (not a `blob:` URL), so the app CSP stays as D35 describes it (the same approach as D28).
  5. Searchable-PDF output (a text layer written back into the PDF, `ocrmypdf`) stays in "Later" as a server job.
- **Rationale:** privacy (images and documents never leave the device), the existing zero-CDN rule for PDF tools, and the narrowest CSP change that makes WASM work.

## D37 — OCR assets: hashed `/ocr/<id>/` path, three LSTM cores, `best_int` data (2026-12-17, Builder's Call, Batch 3.6)
- **Context:** D36 says to serve the worker, core and language data from `/ocr/` with long caching that is safe across upgrades.
- **Decision:** `frontend/vite.config.ts` has a small plugin (`rhea:ocr-assets`) that copies a fixed whitelist from `node_modules` into `dist/ocr/<id>/` (and serves it in dev). `<id>` is the first 10 hex chars of sha256 over the versions of `tesseract.js`, `tesseract.js-core` and the two data packages, so a version bump changes the URL and `/ocr/` can be `immutable` for a year. Only the three LSTM cores (`lstm`, `simd-lstm`, `relaxedsimd-lstm`; the worker picks one by feature detection) and the `4.0.0_best_int` language data (LSTM-only: eng 2.95 MB, ind 1.19 MB) ship; `dist/ocr/` is 15.2 MB. The base is exposed to the app as `__OCR_BASE__`. The four packages are pinned exactly (`tesseract.js` 7.0.0 as a dependency, the core and data as devDependencies).
- **Rationale:** the full data and all ten core variants would triple the size for engines the tool never uses.

## D38 — OCR engine behaviour and limits (2026-12-17, Builder's Call, Batch 3.6)
- **Decision:** one tesseract worker per run, created lazily and terminated at the end or on Cancel (every await is raced with the abort signal, because a terminated worker never settles its promises). `workerBlobURL: false` keeps the app CSP unchanged. Text mode uses page segmentation 3 with the dictionaries; Code mode uses 6 with `preserve_interword_spaces` and turns the six `load_*_dawg` dictionaries off. Tesseract drops leading whitespace, so Code mode rebuilds indentation from word boxes (left edge relative to the leftmost line, divided by the median character width, tolerant of ragged edges). Preprocessing defaults: grayscale, contrast stretch, auto-invert for dark images (mean luminance < 115 and at least 60% dark pixels), auto-upscale to about 2000 px on the long side (1–3×).
- **Limits:** images 25 MiB and 50 MP (checked from the file header before decoding), PDFs 50 MiB and 50 pages per run, canvas 4096 px per side and 16 MP, PDF pages rendered at up to 2.5× (about 180 dpi, 2400 px). A page with at least 20 characters of text layer uses it unless "OCR every page" is on.
- **Known limit:** indentation can be off by one column on deeply nested lines, and look-alike characters (`!`/`l`, `$`/`%`) are still sometimes misread, which is why the output is editable.

## D39 — Workspace and shared-lib touches made for OCR (2026-12-17, Builder's Call, Batch 3.6)
- **Decision:** (1) `pnpm-workspace.yaml` `allowBuilds` gets `tesseract.js: false`: its only postinstall prints a donation message and made `pnpm add` fail with `ERR_PNPM_IGNORED_BUILDS` (same per-package style as `esbuild`, no blanket approval). (2) `getPdfJs()` in `@/lib/pdf-thumbnails` is now exported so the new `@/lib/pdf-text` reuses the bundled worker setup instead of configuring pdf.js twice.

## D40 — `/ocr/` CSP keeps `connect-src 'self' data: blob:` until a gateway run shows it can shrink (2026-12-17, Builder's Call, Batch 3.6)
- **Decision:** the `/ocr/` policy is `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' data: blob:; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`. `data:` and `blob:` mirror the app CSP because the embedded-WASM core may read a data URL. On 2026-12-17 the Docker Desktop gateway (port 2222) served `/ocr/<id>/worker.min.js` with this CSP and an OCR run through `http://127.0.0.1:2222/tools/ocr` read the text with no `/ocr/`-related CSP violation. Whether `data:`/`blob:` can be dropped is still untested; try it on the server.

## D41 — Continuous deployment through a self-hosted runner on the home server (2026-12-17, owner decision)
- **Context:** CI (`.github/workflows/ci.yml`) checks and builds every push, but deploying is a manual `git pull && docker compose up -d --build` on the server. The server sits behind a Cloudflare Tunnel with no inbound ports, and the repo is **public**, where GitHub advises against self-hosted runners because a fork's pull request can run code on them.
- **Decision (owner answers 1b 2a 3a 4b):**
  1. A GitHub Actions **self-hosted runner** on the server deploys. It is guarded so that only the `deploy.yml` workflow from `main`, triggered by a successful CI push run (or a manual dispatch on `main`), can run a job on it; the guards are listed in [`docs/plans/batch-p.5-design.md`](plans/batch-p.5-design.md) §3.
  2. **Automatic:** every push to `main` whose CI run passes is deployed, with an automatic rollback to the last good commit when the post-deploy checks fail.
  3. The server is **x86-64 (amd64)**; images are built on the server, so nothing is multi-arch.
  4. **No database backup** before migrations. Because a code rollback cannot undo a migration, every migration must be backward-compatible with the release before it (expand first, contract in a later deploy).
- **Rationale:** the owner's choice; the runner needs no inbound access and no deploy secret stored in GitHub, and the guards make a fork PR unable to reach it. The owner accepts the remaining risk of a self-hosted runner on a public repo and of migrations without a backup.

## D42 — Deploy script and workflow details for Continuous deployment (2026-12-17, Builder's Call, Batch P.5 Group A)
- **Decision:** (1) `deploy.yml` runs the `deploy.sh` of the **commit being deployed** (`git show <sha>:deploy/deploy.sh`), after checking in the workflow that the sha is on `origin/main`; a new post-deploy check therefore applies to the commit that introduces it. A broken script fails before any container changes. (2) For a `workflow_run` trigger, only the **tip of `main`** deploys; a late CI run for an older commit is skipped green with a note, so an old commit can never go live over a newer one. A manual dispatch may deploy any commit of `main` (that is the manual rollback). (3) `deploy.sh` reads the services to wait for from `docker compose config --services` (so the profiles in `deploy/.env` decide), waits for `healthy` (or `running` without a healthcheck, or `exited 0` for `migrate`), and finds the `/ocr/<id>/` folder by asking the gateway image. (4) The checks include "the app CSP has no `wasm-unsafe-eval`" (D36). (5) `RHEA_MAIN_REF`, `RHEA_DIR`, `RHEA_STATE_DIR`, `RHEA_BASE_URL` and `RHEA_HEALTH_TIMEOUT` are environment overrides for tests; the production defaults need none. (6) If the failed commit is also the recorded last good one, there is nothing earlier to roll back to and the script says so.
- **Rationale:** each choice keeps the deploy decision on the server's side of the guards and keeps the rollback honest.

## D43 — CI details for Batch P.5 (2026-12-17, Builder's Call, Batch P.5 Group A)
- **Decision:** the `ci` workflow keeps its name and checks; image builds moved from `docker build` to `docker/build-push-action` with a per-image GitHub Actions cache scope; `shellcheck` and `actionlint` run in a second job; `actionlint` is the pinned release verified against its sha256, and `.github/actionlint.yaml` declares the `rhea-deploy` label (a file outside the Group A list, needed for a clean run). The concurrency group is `ci-<head_ref>` for pull requests and `ci-<sha>` for pushes, so a `main` run is never cancelled **or replaced while pending** (a shared group would drop all but the newest queued run).
- **Known limit:** GitHub keeps only the newest *waiting* run per concurrency group, so with `deploy-production` busy, an intermediate waiting deploy can be replaced by a newer one. That is harmless: only the tip of `main` deploys anyway (D42).

## D44 — Runner guard facts and what is untested (2026-12-17, Builder's Call, Batch P.5 Group A)
- **Decision:** `deploy/runner-guard.sh` relies on four default variables that GitHub documents for job-started hook scripts ("Scripts have access to the default variables"): `GITHUB_REPOSITORY`, `GITHUB_REF`, `GITHUB_EVENT_NAME`, `GITHUB_WORKFLOW_REF` (docs: *Running scripts before or after a job*, and *Variables reference*). The hook script must have a `.sh` extension and a non-zero exit stops the job. A missing variable counts as a mismatch (fail closed). The values are constants in the script, not configuration.
- **Untested:** the script was exercised with synthetic variable sets only. That a real runner passes these variables to the hook (in particular `GITHUB_WORKFLOW_REF`) is confirmed by the docs but not by a run; the first Group B run proves it (`deployment.md` §10 step 5). If a variable is empty there, the guard refuses every job, including `deploy`, which is the safe direction.

## D45 — Serve `.mjs` as JavaScript with an `include` + `types` pair at server level (2026-12-17, Builder's Call, Batch 4.4.5)
- **Context:** the nginx image's `mime.types` has no `mjs`, so pdf.js's module worker (`assets/pdf.worker.min-*.mjs`, in use since Batch 3.4) was `application/octet-stream` and refused by the browser under `X-Content-Type-Options: nosniff` (audit 2026-12-17-batch-3.6, finding 1).
- **Decision:** `deploy/nginx.conf` re-includes `/etc/nginx/mime.types` and adds `types { text/javascript mjs; }` in the `server` block. A `types {}` block alone replaces the whole inherited map (`.css`, `.svg` and `/` would become `octet-stream` and the page would download), so the `include` is part of the fix. Side effect, intended by the existing `gzip_types` entry: the worker is now gzip-compressed (`Vary: Accept-Encoding`). Guards: `deployment.md` §6 check 9, a `deploy.sh` post-deploy check (the hashed file name is read from the gateway image), and a CI step that starts the built `tools-gateway` image with `deploy/nginx.conf` and asserts the worker is JavaScript and the stylesheet is still `text/css`.
- **Rationale:** the smallest change that fixes the type without touching any other type, header or location.

## D46 — One `Cache-Control` per response for `/assets/` and `/ocr/`, chosen by status (2026-12-17, Builder's Call, Batch 4.4.6)
- **Context:** `expires 1y` plus `add_header Cache-Control "…immutable" always` sent two `Cache-Control` lines on every file and marked every 404 `immutable` for a year (audit 2026-12-17-batch-3.6, finding 2). Batch P.5 deploys automatically, and a chunk can be briefly missing during a deploy.
- **Decision:** a `map $status $hashed_asset_cache_control` at the top of `deploy/nginx.conf` gives `public, max-age=31536000, immutable` for 200, 206 and 304 and `no-store` for every other status; both locations use `add_header Cache-Control $hashed_asset_cache_control always;` and no `expires`. Consequences: one header everywhere; 403/5xx are never cached long either; the `Expires` header is gone (`Cache-Control` wins in every current client). `no-store` rather than silence, because Cloudflare may otherwise cache a 404 of a static file extension for a few minutes. The security headers keep `always` and are untouched. Guards: `deployment.md` §6 checks 7–8, four `deploy.sh` checks (found: one immutable header; missing: 404 + `no-store`, for both trees) and the CI gateway step.

## D47 — Text to Image: a browser mini editor with bundled open fonts (2026-12-17, owner decision)
- **Context:** the owner wants a simple, non-AI "text to image" tool (type "YOLO", style it, download it), with themes, working like a small editor.
- **Decision:**
  1. One browser tool, slug `text-to-image`, category `image`, `executionMode: 'browser'`. Nothing is uploaded; the design is drawn on a canvas and exported locally.
  2. **A mini editor:** several text layers on one canvas, each selectable, movable by drag and by keyboard, with its own style; a layer list (reorder, hide, duplicate, delete); undo/redo; one-click themes; a background (solid, gradient, transparent or a local image); size presets.
  3. **Bundled fonts (narrow exception to D16):** about 6–8 open-licence fonts (OFL or Apache 2.0), self-hosted from the site, loaded only when this tool opens, with their licences shipped. D16 still holds for the app's own interface.
  4. **Export:** PNG, JPEG and WebP at 1×, 2× or 3×, and copy to the clipboard. **No SVG.**
  5. Nothing persists: the design lives in the tool's local state (golden rule 6) and is gone on reload.
- **Rationale:** the owner's answers (bundle the fonts, skip SVG, image category, "make it like mini editor tools"). Bundled fonts make a theme look the same on every device, which system fonts can't.

## D48 — Text to Image fonts: eight Fontsource families, Latin + Latin Extended, as dev dependencies (2026-12-17, Builder's Call, Batch 3.7)
- **Decision:** Anton (meme, condensed; the open stand-in for Impact), Lilita One (bold display), Pacifico (script), Caveat (handwriting), Playfair Display (serif), Nunito (rounded sans), JetBrains Mono (monospace) and Inter (clean sans). All are SIL OFL 1.1. They come from `@fontsource/*` **devDependencies** of `frontend`; Vite emits only the `latin` and `latin-ext` woff2 files as hashed assets (about 700 KB in total, none in the eager bundle). Single-weight fonts offer only Regular, so bold is never faked. Three system stacks stay as extras. The licence texts load on demand from a "Font licences" disclosure.
- **Rationale:** a package keeps licences and files upstream-maintained; woff2 subsets keep each file under 52 KB; Indonesian needs Latin Extended.

## D49 — Fonts are registered with `FontFace` by the tool, not with `@font-face` CSS (2026-12-17, Builder's Call, Batch 3.7)
- **Decision:** `fonts.ts` imports the woff2 files with `?url`, creates a `FontFace` per family and weight on first use, awaits `load()` and adds it to `document.fonts`. Only fonts a visible layer uses are fetched; every export awaits them first and refuses to export (with a message) if one failed, so a picture never silently uses a fallback font. The families are named `TTI <Name>`, so they never shadow an app font. CSP is unchanged: `font-src 'self' data: blob:` already allows same-origin files.
- **Rationale:** a CSS `@font-face` would be downloaded by the browser only when text uses it, but the canvas cannot wait on that; explicit loading gives a promise to await.

## D50 — Text to Image document model (2026-12-17, Builder's Call, Batch 3.7)
- **Decision:** layer `x`/`y` are offsets of the layer's centre from the canvas centre, so "fit to text" grows symmetrically and centring is `0, 0`. Gradient angles use the CSS convention. Outline is a stroke of twice the width under the fill (so `width` shows outside the glyphs). Opacity paints the layer on a scratch canvas first so outline, fill and shadow fade as one shape. Letter spacing is drawn per grapheme (kerning is lost only when spacing is non-zero). A theme restyles the font, fill, outline, shadow, opacity and spacing of the selected layer (or all layers with no selection) and the background, and keeps position, size, rotation and text; a picture background is kept. Undo history stores the document only: the decoded background bitmap stays outside it, so undoing past picking a picture leaves the bitmap loaded but unused. History is 100 steps; edits with the same key (typing, a slider drag, an arrow-key run, a drag) are one step.
- **Limits:** 20 layers, 1,000 characters per layer, 64–8192 px canvas sides; export at most 8192 px per side and 32 MP; background pictures at most 25 MB and 50 MP, checked from the file header before decoding (D38 style).

## D51 — Text to Image export and clipboard (2026-12-17, Builder's Call, Batch 3.7)
- **Decision:** the export size is checked against the caps before any canvas is created, with a message that names the largest scale that fits. JPEG fills a chosen colour first; WebP and PNG keep transparency. The result's MIME type is checked, so a browser that cannot encode WebP says so. "Copy PNG" passes a promise to `ClipboardItem` (Safari needs this) and is disabled with an explanation where the Clipboard API cannot write images.

## D52 — Short links open a preview page first (2026-12-17, owner decision; amends D33)
- **Context:** the owner wants visitors of a short link to see what the destination is before they go there. D33 made `/s/:code` an immediate `302`.
- **Decision (owner answers 1b 2a 3a 4a 5a):**
  1. **Every** short link shows the preview page; there is no per-link setting and no direct-redirect mode.
  2. The visitor must click **Continue**; there is no automatic countdown.
  3. The page shows the destination's preview image through a same-origin, SSRF-safe proxy (as D27 does for thumbnails); the visitor's browser never contacts the target before Continue.
  4. The destination is fetched **when the link is visited** and the result cached for about an hour, so a page that changes after the link was made is caught.
  5. Preview views and Continue clicks are **counted separately** (`previewCount`, `clickCount`), and both are shown in the tool.
  How it works (routes, warnings, cache, limits) is in [`docs/plans/batch-4.8-design.md`](plans/batch-4.8-design.md).
- **Rationale:** the owner's answers. Fetching server-side keeps the visitor's IP from the target until they choose to go, and a visit-time fetch catches bait-and-switch links.

## D53 — Short-link preview: parser, fetch limits and cache (2026-12-17, Builder's Call, Batch 4.8)
- **Context:** D52 needs the server to read a destination's title, description and image safely when a link is visited.
- **Decision:**
  1. **Parser:** `htmlparser2` (maintained, streaming SAX tokenizer, no DOM, no script execution) fed 16 KB chunks, stopping at `</head>` or `<body>`; charset order BOM, header, `<meta>` (first 4 KiB), UTF-8. Values lose control and bidi characters, are entity-decoded, whitespace-collapsed and capped at 200 / 500 / 100 characters.
  2. **Fetch:** only `infra/safe-fetch.ts`; at most 512 KiB of HTML (truncate mode) and a 1 MiB image kept only if its magic bytes say PNG/JPEG/GIF/WebP (never SVG); 5 s idle timeout, 7 s page total, 4 s image total (worst case about 11 s, under nginx's 15 s `/s/` read timeout); 5 redirects; User-Agent `RheaLinkPreview/1.0 (+https://<first site host>)`; no cookies. Only HTML that is not a download is read.
  3. **Cache:** in memory, keyed by target URL, LRU, 500 entries; 60 min for results, 5 min for failures; at most 32 images; concurrent visits share one request (single-flight).
  4. **Guard:** the SSRF guard (`validateShortLinkTarget`, with a DNS check) runs on every visit, also when `URL_SHORTENER_PREVIEW_FETCH=false`. A destination, or a redirect hop, that now resolves to a non-public address is a hard stop: no Continue, and `/go` refuses with `LINK_BLOCKED` (403).
- **Rationale:** a streaming tokenizer bounds memory and avoids executing or building a DOM for hostile pages; the timeouts keep a slow destination from outliving the gateway; the guard on `/go` closes DNS-rebinding after creation.

## D54 — Short-link preview: warnings, routes and counting details (2026-12-17, Builder's Call, Batch 4.8)
- **Decision:**
  1. The three `/s/` routes each have their own `@fastify/rate-limit` bucket per IP (the plugin keys buckets per route).
  2. `www.x` versus `x` is not "goes somewhere else". A non-HTML, non-download type such as a PDF gets an info note ("not a web page").
  3. `/go` uses the cached result if there is one, otherwise only the cheap guard; it never fetches the page.
  4. A request that opens `/s/<code>` counts as a preview even when it is a chat unfurl bot, since the page is the same.
  5. `og:image` is an absolute URL built from the first `URL_SHORTENER_SITE_HOSTS` entry, never from the `Host` header.
  6. `previewCount` was added in the additive migration `20261217000000_short_link_preview_count`; `clickCount` now means visitors who clicked Continue (older links keep their earlier redirect counts).

## D55 — Short-link previews get a server-side screenshot from an isolated headless browser (2026-12-17, owner decision; extends D52)
- **Context:** the preview page (D52, Batch 4.8) shows the destination's own preview image, which many sites don't provide. The owner wants the server to open the link and take a screenshot.
- **Decision (owner answers a 1a 2a):**
  1. **Self-hosted headless Chromium**, not a hosted screenshot service. It runs in **its own container** with no credentials and no access to Redis, MySQL, the backend or the host; every request it makes goes through the SSRF egress proxy (D23), WebRTC is off, and memory, CPU and process counts are capped. Details: [`docs/plans/batch-4.9-design.md`](plans/batch-4.9-design.md) §3.
  2. **When:** a screenshot is taken when a link is created, and again on a visit when the last one is more than about an hour old; visitors see the previous one meanwhile. It runs as a background job on the worker profile.
  3. **What the page shows:** the screenshot first; the destination's own preview image when the screenshot failed or shows a bot challenge.
- **Rationale:** the owner's choice: free per screenshot and nothing sent to a third party, at the cost of a heavier worker stack and a browser that must be kept patched. The isolation in point 1 is what makes running untrusted pages on the home server acceptable.

## D56 — Screenshot browser: source, driver and sandbox (2026-12-17, Builder's Call, Batch 4.9)
- **Context:** D55 asks for a self-hosted headless Chromium in its own container (design §3 rows 1, 6, 8).
- **Decision:**
  1. **Source:** Debian's `chromium` package (trixie; 156.0.8078.149 when built), so security fixes arrive with each image rebuild. Driven by a **pinned `playwright-core` 1.66.0** (`PLAYWRIGHT_CORE_VERSION` in `backend/Dockerfile`; also a devDependency for types and tests). Playwright's own bundled Chromium is not used (no browser download, and Debian's updates are what the monthly rebuild relies on).
  2. **Driver:** a small agent (`backend/src/browser-agent/`, bundled to `dist/browser-agent.js`, the only code in the container) with one `POST /capture` behind a bearer secret, instead of exposing CDP or a Playwright server. It accepts only a URL (no proxy, header or script from the caller). WebP is encoded by Chromium over CDP (`Page.captureScreenshot` format `webp`), so no image library is needed.
  3. **Sandbox: Chromium's own sandbox is ON.** Docker's default seccomp profile blocks it ("No usable sandbox"), so `deploy/browser-seccomp.json` is Docker's default profile plus `clone`, `unshare`, `setns` and `chroot` (found by bisecting: the first three alone are not enough, `chroot` is needed; `mount`, `umount2` and `pivot_root` are not). These only work inside the user namespace Chromium creates, since the container has no capabilities. `BROWSER_NO_SANDBOX=true` exists for hosts whose kernel refuses unprivileged user namespaces (Ubuntu 24.04 AppArmor restriction); using it must be recorded here for that server, and rows 1–5 of the design are then the containment.
  4. **Fonts:** Liberation, DejaVu, Noto Color Emoji and WenQuanYi Micro Hei (small CJK coverage; Noto CJK would add about 100 MB).
  5. **User agent:** a plain desktop Chrome string with the real major version (sites serve a bot wall to "HeadlessChrome" even when they would show the page); the page fetch of Batch 4.8 keeps its honest `RheaLinkPreview` agent.
- **Rationale:** a maintained package that updates on rebuild, a control surface of one validated endpoint, and the sandbox kept on wherever the host allows it.

## D57 — Screenshot browser: network, channel and per-job limits (2026-12-17, Builder's Call, Batch 4.9)
- **Decision:**
  1. **Networks:** `browser_net` is `internal: true` with a fixed subnet `10.89.250.0/24`; the worker is `10.89.250.10` and the browser `10.89.250.20` (static, so the proxy can bind one address). The browser's egress proxy is a second instance of the D23 proxy **inside the worker**, bound to `10.89.250.10:3128` and never to a wildcard (`SCREENSHOT_PROXY_BIND` is refused when it is `0.0.0.0`/`::`). The agent listens on `browser:3001`.
  2. **Secret:** `SCREENSHOT_BROWSER_SECRET` (at least 32 characters) from `deploy/.env` or the shell running Compose, given to the worker and, as `BROWSER_CONTROL_SECRET`, to the browser container only. The browser container has no `env_file`. A compromised renderer can read the secret inside its own container; it protects the agent from the other members of `browser_net`, not from the browser itself.
  3. **Chromium switches:** `--proxy-server` + `--proxy-bypass-list=<-loopback>` (Chromium would otherwise never proxy loopback), `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE <proxy>"` (an unproxied connection has nowhere to go), WebRTC `disable_non_proxied_udp` plus an init script that removes the WebRTC objects, QUIC off, background networking off, pop-up blocking kept on (Playwright turns it off by default). A managed policy (`backend/browser/policy.json`) refuses downloads, pop-ups, `file:`/`ftp:`/`chrome:`/`devtools:`/`view-source:` and all permissions.
  4. **Limits:** fresh context per job; 15 s navigation, up to 3 s settle, 25 s hard kill (the whole browser is dropped); the worker gives up at 30 s; one capture at a time (`busy`); the browser restarts after 20 captures. WebP at quality 72, then 55, then 40 until it fits 400 KB, else the job fails `too-large`. `pids_limit: 256`: measured on one browser, idle (warm) 159 MiB and 99 threads, peak 318 MiB and 142 threads; the agent alone is 60 MiB and 8. Two browsers at once exceed 256, which is why only one capture runs.
- **Rationale:** every row of design §3 needs a concrete switch; each was exercised against a real browser (`browser-integration.test.ts`, `deploy/check-browser-isolation.sh`).

## D58 — Screenshot jobs: queue, storage, caps and TTLs (2026-12-17, Builder's Call, Batch 4.9)
- **Decision:**
  1. **Queue `link-screenshot`**, concurrency 1, job id `shot-<first 40 hex of sha256(target URL)>` (one job per destination; `removeOnComplete`, failed jobs kept an hour). A producer queues nothing when no worker is listening, when `waiting + active` reaches `URL_SHORTENER_SCREENSHOT_QUEUE_MAX` (20) or the hour's count reaches `URL_SHORTENER_SCREENSHOT_HOURLY_CAP` (60); the worker counts a start in Redis and refuses past the cap, so the cap holds whoever queues.
  2. **Storage:** Redis only. `shot:img:<key>` and `shot:meta:<key>` (7 days), `shot:fail:<key>` (15 minutes, so a failing site is not retried on every visit), `shot:cap:<hour>`. Refresh age 60 minutes (`URL_SHORTENER_SCREENSHOT_REFRESH_MINUTES`).
  3. **When:** on creation (after warming the 4.8 preview, which says whether the destination is a web page) and on a visit that finds none or a stale one, in the background; the page never waits. Never for blocked, download, non-HTML or disabled destinations. A destination whose 4.8 page fetch merely failed (a 403 for our bot agent, a timeout) is still queued: a real browser often succeeds.
  4. **Off means 4.8:** screenshots need `URL_SHORTENER_PREVIEW_FETCH=true` as well (a screenshot is also an outbound request to the destination), Redis, a listening worker and the browser; any failure reads as "no screenshot". With the flag off the page is byte-for-byte the 4.8 page (tested). The worker re-runs the address guard right before the browser opens the URL.
- **Rationale:** the caps and the single-job rule bound the cost of untrusted pages; Redis TTLs need no cleanup job.

## D59 — Screenshot usability heuristic (2026-12-17, Builder's Call, Batch 4.9)
- **Decision:** one constant (`CHALLENGE_SIGNALS` in `screenshot/heuristics.ts`) decides a **challenge**: a `cf-mitigated` header; a main-frame 403, 429 or 503; a request to `/cdn-cgi/challenge-platform/` (and a few other challenge paths); a title such as "Just a moment", "Attention Required", "Access Denied" or "verify you are human"; a captcha frame (hCaptcha, Cloudflare Turnstile, Google reCAPTCHA paths) covering at least 40% of the viewport. Other statuses of 400 and above, the browser's own error page and `about:blank` are **error**. A WebP under 2,500 bytes (a page of one colour) is **blank**. Only **ok** is shown; challenge images are kept but never shown. Real checks on 2026-12-17: `nowsecure.nl` stored as `challenge` (status 403), `g2.com` as `challenge` (Cloudflare request), `example.com` and `github.com` as `ok`.
- **Rationale:** cheap, explainable signals tuned from fixtures and real sites without a design change; the blank check by encoded size avoids an image decoder.
- **Not covered by `pnpm check`:** `browser-integration.test.ts` needs the browser container, so it skips elsewhere; CI builds the image and checks Chromium starts, and the real run is `docs/design/deployment.md` §9. Chromium also makes a few background requests to Google endpoints (`accounts.google.com`, `update.googleapis.com`) that reach only public addresses through the proxy; a policy or flag to silence them is a follow-up.

## D60 — PDF Compressor runs in the browser, with a text-keeping mode and a pages-as-images mode (2026-12-17, owner decision; the Ghostscript server tool stays in "Later")
- **Context:** Rhea has no PDF compressor. The backlog had only a server tool (Ghostscript in the worker), which waits on uploads (Batch 4.6), a generic job flow and the deploy (Batch 4.5). Ghostscript and MuPDF also exist as WASM, but both are AGPL, so shipping them to visitors is out.
- **Decision (owner answers 1a 2a 3a):**
  1. **A browser tool,** `pdf/pdf-compressor`, built on the libraries the PDF tools already use (`pdf-lib`, `pdfjs-dist` through `@/lib/pdf-thumbnails`); the file never leaves the browser. Two modes:
     - **Keep text** (default): shrinks the photos inside the PDF (lower resolution, re-encoded as JPEG), can drop metadata, and repacks the file. Text, links, bookmarks and form fields survive. Images it can't redo faithfully are left as they are and counted in the report.
     - **Pages as images:** renders every page to a JPEG and rebuilds the PDF from them. The biggest saving, but text is no longer selectable or searchable; the UI says so before and after.
  2. **Settings:** three presets (Small, Balanced, High quality) that set resolution and JPEG quality, and an **Advanced** panel with both values.
  3. **One file at a time,** like the other PDF tools.
- **Rationale:** ships now with no server, keeps files private, and costs only the tool's own chunk. A result that isn't smaller than the original is reported and not offered for download. The server Ghostscript version stays in "Later" as an upgrade for text-heavy PDFs, where browser-side saving is small.

## D61 — PDF Compressor presets and limits (2026-12-17, Builder's Call, Batch 3.8)
- **Decision:** presets are **Small** 100 dpi / JPEG 55, **Balanced** 150 dpi / 72 (default), **High quality** 220 dpi / 85. Advanced allows 50–300 dpi and quality 20–95. Limits: 50 MiB per file (as the other PDF tools); **Pages as images** takes up to **300 pages** and renders each page at most 4096 px per side and 16 MP (a bigger page is drawn at a lower dpi and the result says so); **Keep text** skips any single image above 40 MP and any image whose stored data is under 4 KiB.
- **Rationale:** Balanced matches common "ebook" settings; the pixel caps follow D38 so one tab stays alive.

## D62 — How Keep text finds and replaces images (2026-12-17, Builder's Call, Batch 3.8)
- **Decision:** the file is opened with `pdf-lib` and edited **in place**: every image XObject stream is found in the object table and, when it is replaced, keeps its object number, so pages, links, bookmarks and form fields (which are other objects) are never rewritten. Text is not touched at all (the test compares a page's content stream before and after). The resolution target is `dpi × the longest page side in inches` applied to each image's long side, never enlarging: where an image sits on a page is **not** parsed, so a small picture stored at a huge size is shrunk only as far as the biggest page allows. The new image is a canvas JPEG (always 3 components); a gray image is therefore stored as DeviceRGB, and an RGB/ICC image keeps its original colour space entry so samples are not colour-converted. Flate images with a PNG predictor are unfiltered by us (pdf-lib's decoder does not do it). An image is replaced only when the new data is strictly smaller. Optional "Remove metadata" deletes the Info dictionary and the catalog's XMP stream. The saved file is reloaded to prove it opens and has the same page count before it is offered.
- **Rationale:** in-place editing is the only way text, links, bookmarks and forms survive without per-feature copying (the open question in the batch); not parsing content streams keeps the tool small and never makes a page look wrong.

## D63 — What Keep text skips, and why (2026-12-17, Builder's Call, Batch 3.8)
- **Decision:** left untouched and counted: image masks (stencils), images with a `/Mask` or `/Matte`, images used as another image's soft mask (their sizes must stay in step), `/Decode` arrays, any bit depth other than 8, colour spaces other than RGB/Gray (incl. ICC with 3 or 1 components, Cal*): CMYK, Indexed, Separation, DeviceN, Lab; filters other than JPEG, Flate or none (JPEG 2000, JBIG2, CCITT, LZW, RunLength); Flate with the TIFF predictor; JPEGs with 4 components; images the browser can't decode. An image with its own soft mask is redone (the mask is kept as is).
- **Rationale:** each of these needs colour management or pixel-exact data to look the same; a few spare kilobytes are not worth a wrong-looking page.

## D64 — PDF Compressor stays on the main thread; pdf.js `eval` CSP note (2026-12-17, Builder's Call, Batch 3.8)
- **Decision:** both modes run on the main thread with a yield after every image or page, progress and Cancel (an `AbortSignal` checked between items; pdf.js work is cancelled). On a 43 MB, 11-page scan Keep text took about 1.4 s and the browser reported no long task (over 50 ms). A Web Worker was not needed. Through the production gateway the tool needs no CSP change and no request leaves the origin, but pdf.js logs two `script-src` `eval` violations per run; **this is old**: `/tools/pdf-to-image` logs the same two through the gateway, pdf.js falls back to its interpreter and renders correctly. Passing `isEvalSupported: false` in `@/lib/pdf-thumbnails` would silence it (not done here: outside the tool's folder).

## D65 — `browser_net` has no host address: `internal: true` alone still lets the browser reach the host (2026-12-18, planner correction of D55 / batch-4.9-design §3 row 2, from the first server run)
- **Context:** on the server (Docker Engine 29.9.3), `deploy/check-browser-isolation.sh` passed 27 of 28 checks; `browser-net-gateway 10.89.250.1:80` was **reachable**. An `internal: true` bridge has no route out, but Docker still puts the host on it as `10.89.250.1`, so the browser container can open connections to **every host service that listens on all addresses**: on this server aaPanel's nginx (80, 888, 2323, 2727), the aaPanel panel (42069), MySQL (3306, 33060), aria2c RPC (6800), sshd (22) and Docker-published ports. Chromium itself is still forced through the egress proxy, which refuses private addresses, so a web page alone can't use this; it matters when Chromium is compromised, which is the case the container isolation exists for. Docker Desktop on Windows didn't show it, so the build-time check passed.
- **Decision:**
  1. `browser_net` is created with `driver_opts: com.docker.network.bridge.gateway_mode_ipv4: isolated` (Docker Engine 28+), in both Compose files: the bridge gets no host address, so the host is unreachable from the network. Worker ↔ browser traffic on the bridge is unchanged.
  2. `deploy/check-browser-isolation.sh` tests the bridge gateway on several host ports (at least 22, 80, 3306 and 2222), not only 80, and fails if the network has a gateway address at all.
  3. Until that lands on the server, the stopgap is a host firewall rule dropping input from `10.89.250.0/24` (`deployment.md` §9).
- **Rationale:** closes the gap at the network layer instead of relying on host firewall rules that aaPanel can rewrite. Recorded as a correction: the design's row 2 claimed "the host" unreachable, and `internal: true` doesn't deliver that on Linux.

## D66 — Three browser tools: systemd unit builder, Terbilang, Audio trimmer (2026-12-18, owner decision; extends D30)
- **Context:** the owner picked three tools from the 2026-12-18 idea list. All three run in the browser and need no server work.
- **Decision (owner answers 1a 2b 3b):**
  1. **Audio trimmer** (`media/audio-trimmer`): opens MP3, WAV, OGG and M4A with the browser's own decoder; start and end on a waveform, fade in and fade out, play the selection; exports **WAV and MP3**. The MP3 encoder is a LAME port that loads only on this tool and must be **pure JavaScript**: the app CSP has no `'wasm-unsafe-eval'` outside `/ocr/` (D37), and this tool doesn't get an exception. LAME's LGPL is acceptable as an unmodified, separate library; its licence notice ships with it.
  2. **Terbilang** (`productivity/terbilang`): numbers to **Indonesian and English** words; optional currency word (rupiah / dollars, or none), decimals ("koma lima" / "point five"), negatives ("minus" / "negative"), lowercase, Title Case or CAPITALS, up to the quadrillions; Indonesian uses "se-" forms (seratus, seribu, sebelas, sepuluh) correctly, and English follows the short scale.
  3. **systemd unit builder** (`network/systemd-unit-builder`): `.service`, `.timer`, `.socket` and `.path` units from a form, with a hardening section (safe presets, each option explained in one line), schedule presets plus a checked `OnCalendar` field for timers, highlighted editable output, the install commands, and pasting an existing unit to edit it in the form (unknown keys are kept, not dropped).
  4. **The shared `CodeEditor` gains an `ini` language** (a small stream parser next to `toml`, `env` and `prisma`) for systemd units and future `.ini` / `.conf` tools; this amends the golden rule 9 list (D30).
- **Rationale:** useful in the owner's sysadmin and Indonesian work, private (nothing leaves the browser), and each costs only its own chunk plus a meta in the eager bundle.

## D67 — MP3 encoder: `@breezystack/lamejs` (2026-12-18, Builder's Call, Batch 3.9)
- **Decision:** `@breezystack/lamejs@1.2.7`, a maintained TypeScript-typed fork of the LAME port `lamejs`. Checked: **pure JavaScript** (no `.wasm` file, no `WebAssembly` reference in the bundle, so no CSP change); **LGPL-3.0**, used unmodified as a separate lazy chunk (`lamejs-*.js`, 162 kB raw, about 58 kB gzip) with the LAME acknowledgement shown in the tool when MP3 is chosen (`mp3-notice.ts`); last release 2023-10-17, ships its own types. The original `lamejs` 1.2.1 (2022, unmaintained, 6.4 MB package, no types) was rejected. It is imported only from `audio-trimmer/mp3.ts` through `import()` inside the export handler.
- **Rationale:** the only pure-JS LAME port that is typed and not abandoned; the WASM builds would need `'wasm-unsafe-eval'` (D37, D66).

## D68 — Audio trimmer caps and decoding (2026-12-18, Builder's Call, Batch 3.9)
- **Decision:** file at most **20 MiB**, duration at most **20 minutes**, decoded PCM at most **450 MiB** (a WAV's duration is read from its header before decoding). Over a cap the tool shows a plain message and does nothing. The file is decoded at a fixed 44,100 Hz (the browser resamples), only the first two channels are kept, selections are at least 0.05 s, fades at most 30 s and linear, MP3 bitrates are 96–320 kbps (default 192). WAV is 16-bit PCM. The encode runs on the main thread in 1152-sample blocks with a yield every 24 blocks, progress and Cancel; a 30 s stereo selection took about 2 s.
- **Rationale:** keeps memory bounded (20 min stereo at 44.1 kHz is about 400 MB of floats); no worker was needed.

## D69 — systemd unit builder: the editor is the paste box; unknown keys survive (2026-12-18, Builder's Call, Batch 3.9)
- **Decision:** the output `CodeEditor` is editable and its text is parsed back into the form, so pasting a unit there is the "edit an existing unit" flow. The parser is lossless (comments, blank lines, continuation lines and unknown keys or sections are kept; keys the form did not touch are written back byte for byte). Hardening has 19 options, each with a one-line explanation and a caution, and four presets: None, Basic, Strict, Maximum (`ProtectSystem=strict`, which needs `ReadWritePaths=` for anything the service writes). `OnCalendar` is checked by a subset parser: shorthands, `[Dow] [Y-]M-D [H:M[:S]]`, lists, ranges, steps and `UTC`; it rejects what it can't parse (`~`, backwards ranges, out-of-range values). Next runs are shown in local time; for other named time zones the tool says it can't compute them. Checked in the browser: `ssh.service` pasted back gives every key again.

## D70 — Terbilang input parsing (2026-12-18, Builder's Call, Batch 3.9)
- **Decision:** accepts a sign (`-`, `−`, `+`), a `Rp`/`IDR`/`$` prefix, spaces and `_`. With both separators the last one is the decimal point and the other must group by three. A single separator that occurs more than once is grouping. A lone `1.250` is read as Indonesian thousands (1250) and flagged "Check the reading" (`1,250` as English thousands); `0.250` and `1.5` are decimals. A Number format select (Auto, Indonesian, English) forces a reading. Limits: 18 integer digits (999 quadrillion), 20 decimals, 80 characters. Decimals are read digit by digit. "satu juta", "seratus", "seribu", "sebelas"; zero is "nol" / "zero"; negative zero gets no sign.

## D71 — `ini` language and file extensions (2026-12-18, Builder's Call, Batch 3.9)
- **Decision:** `CodeEditor` language `ini`: `[section]`, `#`/`;` comments at line start, `key=value`, `\` continuations, `$VAR` and `%x` specifiers, booleans, numbers with units. File-name detection maps `ini`, `conf`, `service`, `timer`, `socket`, `path`. Golden rule 9's list gains `ini`.

## D72 — Photo Collage: a browser editor for many photos, with captions, layouts, filters and a draft kept on this device (2026-12-23, owner decision; amends D47 point 3 and `security-and-privacy.md` §1 and §3)
- **Context:** the owner wants a tool like Text to Image (D47) that starts from a blank canvas and takes many photos, to arrange, resize, crop and style freely.
- **Decision (owner answers 1b 2a 3a 4a):**
  1. **One browser tool,** `image/photo-collage` ("Photo Collage"), `executionMode: 'browser'`; nothing is uploaded. Canvas size presets (Text to Image's, plus A4 and 4×6 in at 300 dpi, and custom); a solid, gradient or transparent background; photos added by picker, drag and drop or paste; move, proportional resize (a photo is never stretched), edge trim, rotate, flip, snapping, multi-select with align and distribute, stacking order, lock and hide; a crop mode with aspect and shape presets; per-photo border, corner radius, shadow and opacity; undo/redo, keyboard and number fields; export PNG, JPEG or WebP at 1–3× and copy to the clipboard (as D51). No SVG (as D47).
  2. **Text captions (1b):** simple text layers (font, size, colour, bold, alignment, outline, shadow) in Text to Image's eight bundled fonts. The font catalogue and loader move to shared code under `frontend/src/lib/`. **Amends D47 point 3:** the fonts load only in the tools that draw text with them (Text to Image and Photo Collage), never in the app's own interface or the eager bundle.
  3. **Layouts (2a):** one-click layouts (grids, one large photo with smaller ones, strips) with gap, padding and corner settings; afterwards every photo stays freely editable.
  4. **Filters (3a):** brightness, contrast, saturation, grayscale, sepia and blur per photo, looking the same in the preview and at every export scale.
  5. **A draft kept on this device (4a):** the current collage, photos included, is saved automatically in this browser (IndexedDB) and restored when the tool opens; "Start over" deletes it. **Amends `security-and-privacy.md` §1 and §3** ("tool inputs are never persisted"): a tool may keep a draft on the device when a D-entry allows it. So far that is Local Scratchpad, which has kept `tools:scratchpad:v1` in `localStorage` since Batch 2.2 although the doc said otherwise, and Photo Collage. Such a draft uses its own key or database, carries a version, is validated and size-capped on load, never leaves the device, is labelled "saved in this browser" and can be deleted. It stores what the tool needs, not the original file: Photo Collage keeps downscaled, re-encoded photos, so no camera or location data. Text to Image still keeps nothing (D47 point 5).
  6. **Shared code instead of a copy:** the undo history, export planning, canvas-to-file export, clipboard copy and image-file checks move from `text-to-image` to `frontend/src/lib/`, and both tools use them; Text to Image behaves exactly as before.
  7. **Two batches:** 3.10 (the editor) and 3.11 (captions, layouts, filters and the draft). Design: [`docs/plans/batch-3.10-design.md`](plans/batch-3.10-design.md).
- **Rationale:** the owner's answers. Photos never leave the device, and sharing the editor plumbing keeps one tested copy instead of two that drift apart.

## D73 — Photo Collage editor: shared code, limits, gestures, drawing, memory and the crop view (2026-12-24, Builder's Calls, Batch 3.10)
- **Context:** D72 and `docs/plans/batch-3.10-design.md` leave these open or say "the builder measures". Each was settled while building Batch 3.10 and checked in a real browser; the code comments cite this entry.
- **Decision:**
  1. **Shared code (D72 point 6).** `frontend/src/lib/` gains five modules used by `text-to-image` and `photo-collage` and imported by nothing eager: the pure `editor-history` (undo with coalescing, 100 steps), `editor-maths` (clamp, colour, angle, gradient line), `image-export` (formats, scales, the 8192 px / 32 MP caps, `planExport`, `safeFileName`) and `image-input` (header sniffing, the 25 MiB / 50 MP checks), and `image-canvas`, the one DOM module (`decodeImageFile`, `encodeCanvas` with the MIME check, `canCopyImage`, `copyImageToClipboard`). Their tests moved with them. In the build they are one lazy chunk (`image-canvas-*.js`, 7.1 kB, 3.1 kB gzip) that both tool chunks import; neither tool chunk imports the other. The small form pieces in `photo-collage/fields.tsx` stay a separate copy of Text to Image's: a second user is not yet a reason to grow the tool-kit.
  2. **The tool's files.** Pure: `logic.ts` (document, layers, selection, arranging, import and export rules), `geometry.ts` (rotated rectangles: corners, hit tests, snapping, corner scaling, rotation, align and distribute), `crop.ts` (crop maths). Browser side: `store.ts` (the picture store), `photos.ts` (open one file), `canvas.ts` (drawing and export), then `index.tsx`, `stage.tsx`, `crop-view.tsx`, `layer-list.tsx`, `panels.tsx`, `fields.tsx`.
  3. **The aspect invariant lives in one place.** A photo layer stores its crop (in photo pixels, possibly fractional) and its frame **width**; the frame **height** is always derived (`width × crop.height / crop.width`) in `sanitizeLayer`, so no gesture, number field, undo step or crop can stretch a photo. Typing a height resizes proportionally. Frame 16–16384 px, crop at least 8 photo px, zoom up to 8×.
  4. **Limits (design §10), measured and kept.** 30 photos per collage; 36 pictures in memory (the ones the collage uses plus the ones an undo can bring back); working size: long side at most **2560 px**, never enlarged; file 25 MiB and 50 MP from the header; canvas 64–8192 px; export 8192 px / 32 MP (D51); history 100 steps. Measured in Chromium with 30 synthetic 12 MP JPEGs, each shrunk to 2560 px: about 26 MB of decoded picture per photo (the raw 2560 × 1920 × 4 bytes is 19.7 MB), browser private memory 588 → 1407 MB (+819 MB, nearly all in the GPU process), page renderer +45 MB, JS heap 63 MB; the import took 3.6 s (121 ms a photo) with a longest main-thread task of 75 ms; with 30 photos on the canvas, moving, scaling or rotating one held 20 ms frames at p99 (one 90 ms frame in 405) and moving or selecting all 30 held the display rate; Reset gave the memory back (private 638 MB, GPU 251 MB). The starting values stay. No phone was tried: if one struggles, `WORKING_SIDE = 2048` is about 17 MB a photo.
  5. **Import.** Header first (kind, pixel size, 25 MiB, 50 MP), then `createImageBitmap(file, { imageOrientation: 'from-image' })` with one plain `createImageBitmap(file)` retry; there is **no `<img>` fallback**, which would hold the full-size picture. The picture is shrunk once and the original dropped; a 128 px thumbnail is made (PNG when the photo has see-through pixels, else JPEG). Files go in one at a time with a frame between them; past 30 the rest are skipped and counted; HEIC is named from its header and gets "HEIC photos open only in Safari. Convert it to JPEG first." when the browser cannot decode it. The picker, a drop (anywhere on the editor) and a paste (not into a field) share one queue. While the crop view is open a drop is still claimed, so the browser does not open the file in the tab and lose the collage, but nothing is added and the status says "Finish cropping first, then add photos."; a paste is ignored.
  6. **Placement.** A new photo is centred, fitted inside 60 % of the canvas and never enlarged, offset 24 px on both axes for each photo already there (the offset repeats after six), put on top and selected.
  7. **Gestures.** Handles are 24 px, 44 px on a coarse pointer; the edge (trim) handles are hidden while the frame is under 56 screen px, so they never cover the corners; nothing moves until the pointer has travelled 3 px; snapping (canvas edges and centres, other photos' edges and centres) works within 8 screen px and draws guides. **Alt, not Ctrl/Cmd as the design said, skips snapping for one drag**, because Ctrl/Cmd+click already adds to the selection and Ctrl+click is a right click on a Mac. Alt on a corner handle scales from the centre; Shift on the rotate handle snaps to 15°; arrow keys nudge 1 px, Shift 10 px. Ctrl/Cmd+Z, Y, A and D work anywhere except in a field or the crop view; Delete, Enter and Esc act when the canvas has the focus. Fit everything leaves 4 % of the canvas free on the binding side.
  8. **Drawing and the scale rule.** One painter draws the preview and every export, so they cannot differ. The context is scaled by the export scale, and `effectLengths(layer, scale)` multiplies the lengths a canvas transform does not carry (border, shadow blur and offsets), so a 3× export is the preview, only sharper. A border is a clip plus a stroke of twice its width, so only the inner half shows and the layout never changes. Opacity and shadow go through a scratch canvas, so a photo, its border and its shadow fade as one. The preview's backing store is capped at 16 MP and 8192 px a side. Checked on pixels: a 3× export reduced to 1× differs from the 1× export by 0.14 of 255 on average.
  9. **Memory and undo.** Pictures live outside the history. A picture is closed only when no layer, undo step or redo step uses it **and** it is not newer than the newest picture the editor has rendered (`picturesSeen`), so a photo that is still being added is never released and undoing a delete brings the photo back. When the history would need more than 36 pictures, the oldest undo steps (then the furthest redo steps) are dropped and the tool says "Older undo steps were cleared to keep memory in check." Reset and leaving the page close every bitmap (tested).
  10. **The crop view** is a mode that works on a draft of the layer. Done writes only the crop and the width back to the live layer, by id, as one undo step (writing back a whole copy would overwrite anything that changed meanwhile). Cancel and Esc drop the draft; Enter with nothing changed closes without a step. While it is open the panels are `inert`, Undo and Redo are disabled and shortcuts are ignored; focus moves into the view and returns to the canvas when it closes; the arrow keys move the photo the way a drag does; `+` and `−` zoom only while the view has the focus.
  11. **Numbers and messages.** A number field keeps what is typed while it has the focus and applies it when it is valid, so "1" is not rewritten to "16" on the way to "1000". The status line describes the last action only: the next edit, undo or redo clears it.
  12. **No new dependency.** Everything is a browser API: `createImageBitmap`, canvas, `ClipboardItem`, Pointer Events. An export is redrawn from the canvas, so it carries no camera, date or location data (checked on the bytes of PNG, JPEG and WebP and with the site's EXIF viewer).
- **Rationale:** each choice follows from a measurement or a test named above, and none changes D72. The one place the build differs from the design text is the Alt key in point 7.

## D74 — Photo Collage: resizing snaps like moving (2026-12-24, owner decision; amends D73 point 7 and `docs/plans/batch-3.10-design.md` §5)
- **Context:** Batch 3.10 snaps only while a photo is moved (D73 point 7). Dragging a corner or an edge handle never snaps, so making a photo's edge meet the canvas edge or another photo by resizing takes a steady hand. The owner asked for snapping while resizing too (2026-12-24). The details follow how moving already snaps, so one rule covers every drag.
- **Decision:**
  1. **Corner and edge drags snap** to the same lines as moving: the canvas edges and centre lines, and the edges and centres of the other visible layers, within 8 screen px (`SNAP_THRESHOLD`), with the same guides. The "Snap to guides" switch turns it off, and **Alt skips it for one drag**, as when moving. On a corner Alt still scales from the centre, so there it means "from the centre, without snapping".
  2. **Only the edges that move snap.** A corner drag moves two edges and an edge drag one. The opposite corner or edge stays where it is, and the layer's own centre is not a snapping line while resizing.
  3. **The shape never changes** (D73 point 3). On a corner, when both moving edges are near a line, the nearer one (in screen pixels) snaps and the other lands where the photo's shape puts it. A guide is drawn only for a line an edge really sits on.
  4. **Limits still win.** A snap never takes the frame past its size limits or an edge trim past the photo's own edge; a line that can't be reached isn't snapped to.
  5. **Rotation:** resizing snaps when the layer's rotation is a multiple of 90°, using the edges as they sit on the canvas (at 90° the right-hand handle moves the bottom edge). At any other angle the edges don't line up with the guides, so resizing doesn't snap. Moving a tilted layer still snaps the box around it, as now.
  6. **Exact inputs stay exact.** Number fields, the arrow keys, Fit everything, Fill canvas, align and distribute, and the crop view don't snap. A snapped resize is still one undo step.
  7. **Captions** (Batch 3.11) snap the same way when moved and resized.
  8. **Not included:** snapping to another layer's width or height (equal-size guides) and equal-spacing guides. The owner can ask for them later.
- **Rationale:** the owner's request. Following the move rules means one switch, one key and one set of guides for every drag. Multiples of 90° cover nearly every collage, and skipping other angles avoids sizes that jump on tilted photos.

## D75 — Photo Collage: how resizing snaps, and which icons the flip buttons use (2026-12-24, Builder's Calls, Batch 3.10.1)
- **Context:** D74 settles what resizing snaps to. These are the places it left to the builder. Each is covered by a test, and the whole was run in a real browser with three photos (corner and edge drags, Alt, the switch off, 90° and 30°).
- **Decision:**
  1. **"A multiple of 90°" means within 0.01°.** A rotation typed or Shift-snapped is stored exactly, so this only forgives rounding residue and a hair of tilt: 0.01° moves the far end of a 1000 px edge by 0.17 px. Past it the frame counts as tilted and nothing snaps (0.02° is tilted).
  2. **A line counts only if the edge can get there.** The edge is measured where the pointer asks it to be, before the limits clamp it. A line that would need a width past the limits (16–16384 px), or a trim past the photo's own edge, is skipped. So a limit never makes the frame jump, and a photo at its largest size never "snaps" to a line it cannot reach.
  3. **The nearest line wins.** The line with the smallest gap to the asked-for edge wins, which is the nearer one in screen pixels because both axes share one scale. On an exact tie the first one found wins: vertical lines before horizontal, the canvas's lines before the photos'.
  4. **Guides describe the result.** After the frame is rounded (width, x and y to 3 decimals, height derived), the guides are the lines the moving edges sit on to within 0.01 px, not the line the snap aimed at. A frame with an extreme shape that rounding pushed off a line shows no guide, and a tilted frame never does.
  5. **Where the code lives, so the captions of Batch 3.11 reuse it.** Pure: `crop.ts` `trimExtents` (the smallest and largest extent a side can take); `geometry.ts` `snapScaleFromCorner`, `snapSideExtent`, `cornerGuides`, `sideGuides`, `isAxisAligned`; `logic.ts` `snapScaleLayer`, `snapTrimLayer` and `trimExtentAt` (moved from `stage.tsx`). Moving and resizing share one `snapLines` (the canvas lines and the other visible layers' boxes). The stage only chooses between the snapped and the plain function (the switch and Alt), so a snapped drag is the same single history step as before (`scale:<id>`, `trim:<id>`).
  6. **The flip buttons use the icons that draw the flip:** `CaretsToAxisDashedVertical` (a vertical dashed line with a caret each side) for left to right, and `CaretsToAxisDashedHorizontal` for upside down. lucide's `FlipHorizontal2` and `FlipVertical2` are aliases of the opposite pictures (#21c), so no tool uses them for a flip. A test reads the icon each button renders and the flip it makes.
- **Rationale:** each choice keeps D74 true at its edges. Checked in a real browser: a corner drag asking 7 px short of another photo's edge landed flush on it (425 instead of 418, shape kept, one guide), and the same at the canvas edge; an edge trim 5 px short of the centre line landed on it; with Alt, with the switch off and at 30° the same drags gave the sizes asked for (418, 205 and 80), and at 90° they snapped; every resize undid in one step. Nothing outside `photo-collage/` and the cropper's `index.tsx` changed, and the eager JS stayed at 230.7 kB.

## D76 — OCR: read only the areas you draw on an image (2026-12-24, owner decision; extends D36 and D38)
- **Context:** the OCR tool (`image/ocr`, Batch 3.6) always reads the whole image or page. The owner wants to read just part of an image without cropping it first. Asked 2026-12-24 and answered "1b 2a".
- **Decision:**
  1. **Areas instead of cropping.** On an image's preview the user draws one or more boxes, and Read then reads only those areas. The image itself never changes, so the boxes can be moved, resized or deleted and the image read again without opening the file again. With no box, the whole image is read, as now.
  2. **Several areas (1b), up to 10.** They are numbered on the preview in the order they were drawn, are read in that order, and each gives its own block in the result. The copied and downloaded text has the blocks in that order, separated by a blank line. Deleting an area renumbers the rest. A Clear areas button removes them all.
  3. **Full detail for each area.** Each area is cut from the full-size image **before** the existing preparation (upscale, contrast, invert; D38), so the size caps apply to the area, not to the whole image. A small area in a large photo is read at its own resolution and is not shrunk with the rest of the image.
  4. **Images only (2a).** For a PDF the area controls are not shown, and a short note says areas work on images. PDF pages, which may already contain text and would need a different method, are a later batch if the owner asks.
  5. **Every input works.** Draw, move and resize a box with a mouse, by touch and by keyboard, and delete it with the keyboard. Positions are kept in image pixels, so zoom and window size don't move a box. A box smaller than about 8 × 8 image pixels is not kept. Loading another file clears the areas. Areas are tool state only: not in the URL, the store or storage.
  6. **No change** to the engine, the language data, the `/ocr/` path or its CSP (D37, D40), and no new dependency.
- **Rationale:** the owner's choice. Selecting areas is quicker to adjust than cropping, and cutting each area before preparation gives small text more detail than reading the whole image.

## D77 — OCR areas: where an area is measured and how it is cut (2026-12-24, Builder's Calls, Batch 3.12)
- **Context:** D76 settles what the user sees. These are the mechanics it left to the builder. The cut was settled by running it on rotated phone photos in a real browser (Chrome 159), which a unit test cannot do.
- **Decision:**
  1. **An area is a rectangle in the upright picture,** the picture the preview shows after the JPEG's EXIF turn. Its size comes from the preview's own `naturalWidth` and `naturalHeight` and goes to the engine as `imageSize`. The header read from the file's bytes (`sniffImage`) is the unturned size for a portrait phone photo, so it is only the fallback (`imageSize ?? header`). Before any work starts the engine checks every area against that size, and it refuses a run with more than 10 areas, an area outside the picture, or one under 8 × 8 pixels ("Area 2 is outside the image or smaller than 8 × 8 pixels. Draw it again.").
  2. **The cut is the source rectangle of `drawImage` on a whole, upright decode.** It is not the crop form of `createImageBitmap(file, x, y, w, h)`: in Chrome 159 that form takes the rectangle from the picture turned 180° for JPEGs with EXIF orientation 6 or 8 (portrait phone photos; orientations 1 and 3 are right). On a test photo the same area read "Be a / Mp / ay," that way and reads "ROTATED 77" now. The whole decode is upright in every orientation and is the picture the area was drawn on. The area's own size plans the working canvas (`areaHeader` into `planCanvas`), so the caps and the upscale apply to the area (D76 point 3). A unit test pins the calls: no crop arguments, the rectangle on `drawImage`, the bitmap closed.
  3. **Each area is decoded again** and its bitmap is closed at once, so a run never holds more than one full-size bitmap (about 200 MB at the 50 MP limit, usually far less). The price is one decode per area.
- **Rationale:** the rectangle has to land on the pixels the user drew around, for every photo the preview can show. Measuring in the preview's own size and cutting from an upright decode is the only pair that held in the browser for all four orientations tried (1, 3, 6, 8).

## D78 — OCR areas: gestures, handles, numbers and keys (2026-12-24, Builder's Calls, Batch 3.12)
- **Context:** D76 point 5 asks for every input. These are the details, checked with a mouse, with CDP touch events on a 375 px viewport, and with the keyboard alone.
- **Decision:**
  1. **One gesture, one change.** Pointer events with capture. A press that moves under 3 screen pixels is a click and changes nothing. Draw, move and resize show a live box, and the list changes once, when the pointer is released (a cancelled touch is dropped). Resizing follows the pointer's own movement (`grabOffset`): the distance between the press and the edge is kept, so grabbing a handle off its edge (a finger on a 44 px handle) does not make the edge jump to the pointer. Boxes are placed by percent of the picture, so the preview's size never moves one.
  2. **Handles leave the middle of a small box free.** Handles are 24 px (44 px on a touch screen), and each is held to a third of a small box (`handleHitCap`, never under 20 px). On a touch screen only the four corners are kept: the handles in the middle of a side covered the body of any box a finger can draw on a phone (a line of text is about 25 px tall), and a drag on its middle resized it instead of moving it. Found with touch events at 375 px. Side handles are also left off a box under 56 px on that axis.
  3. **The number sits outside the box,** so it never covers the text being read: above it, below it when there are fewer than 24 px above, and inside its corner only when there is no room either way.
  4. **Keyboard.** The Add area button puts a box of half the picture, centred and shifted for each box already there, and focuses it. On a focused box the arrows move it by 1% of the picture's longer side (at least 1 px), Shift with the arrows resizes it from the bottom-right corner, and Delete or Backspace removes it; the focus then goes to the box that took its place, or to Add area when none is left. Keys with Ctrl, Alt or Meta are left alone, and so is anything typed in a text field. Selection follows focus. Each box is a group named "Area N" and described by its size and place. A polite status line says each change, after a pointer move or resize too, so it never keeps saying "Area 1 added." about a box that has moved.
  5. **Locked while a read runs:** the boxes, the buttons and the keys, so the list cannot change under the run.
  6. **The preview keeps its size** (`max-h-80`). Areas are drawn on it, and the keys and the pixel sizes in the list cover fine work.
- **Rationale:** each point came from using the editor. The off-edge jump and the covered box body only showed with real pointer and touch input; the covered text showed with a tight box around a line of text.

## D79 — OCR areas: how the result reads (2026-12-24, Builder's Calls, Batch 3.12)
- **Context:** D76 point 2 asks for one block per area and a blank line between blocks in Copy and Download.
- **Decision:**
  1. **One editable text box** holds the blocks joined by a blank line (the same join the pages of a PDF use), so what is copied or downloaded is what is shown, and it can be edited. Under it, a line per area says what it found ("Area 2: 14 words, 92% confidence" or "Area 2: no text found"), and a badge says "2 areas read". An area that found nothing leaves no empty paragraph in the text but keeps its line.
  2. **Progress and buttons say area:** "Recognising area 2 of 3", "Preparing area 2 of 3". The button reads "Read 2 areas", or "Read 2 areas again" after a result; with no area it is "Read text" or "Read again", as before.
  3. **A cancel or an error keeps the blocks already read** and says so ("Cancelled. The 3 areas finished before that are kept below."); an error names the area that failed.
  4. **When no area finds text,** the notice says so and suggests drawing larger around the text, or the Invert, Upscale and language settings.
  5. **An image under 8 pixels on a side shows no controls,** only "This image is too small to draw areas on, so the whole image is read.", and is read whole, as before.
- **Rationale:** the blocks are plain text because that is what Copy and Download hand over; the per-area lines keep each area's own confidence visible without putting markers into the text.
