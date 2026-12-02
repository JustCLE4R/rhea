# Rhea Session Memory (`tools.yudistira.dev`)

Distilled facts, user preferences, architectural decisions, and environment gotchas carried over from prior development sessions so a new agent can resume immediately without re-discovering them. Read `AGENTS.md` first for golden rules; use `.agents/skills/` for step-by-step procedures and `.agents/HANDOFF.md` for the full session narrative and ready-to-paste context packet.

---

## 1. Current Verified Baseline
- **Domain & Brand:** Product name is `Rhea` (`frontend/src/lib/site.ts` → `SITE_NAME`). Production domain/subdomain is reserved at **`tools.yudistira.dev`** (`yudistira.dev`). Never revert to `mydomain.dev`, and never create `backend.tools.yudistira.dev` (Cloudflare Free Universal SSL only covers one level: `*.yudistira.dev`).
- **Frontend (`frontend/`, 85 browser tools + 2 server tools: `media/media-downloader`, `network/url-shortener`):**
  - Tools are grouped by category under `frontend/src/tools/<category>/<slug>/` (Decision D20):
    `developer` (24), `generators` (15), `image` (13), `network` (8), `pdf` (10), `productivity` (16), `media` (1); `ai` (0) is registered in `frontend/src/registry/categories.ts` and ready for future tools.
  - **2026-12-02 batch (14 tools built, TypeScript Playground then removed by the user — 13 remain; D28–D31):** code execution and cross-origin requests go through `/sandbox/js-runner` and `/sandbox/http-client` pages (own CSP, `sandbox="allow-scripts"`) via `useSandboxFrame` / `useJsRunner`; shared DDL parser `@/lib/sql-ddl`; CodeEditor gained `java`, `csharp`, `prisma`. New lazy deps: `@dagrejs/dagre`, `imagetracerjs` (`sucrase` removed with the TS playground).
  - **Eager JS is over budget** (227.6 kB vs 220 kB; already 222.8 kB before the batch) — follow-up noted in `docs/agent/14` §1.
  - Gotcha: in this Windows Git Bash, heredocs and `node -e` strings collapse backslashes — edit regexes/escapes with the Edit tool, not shell scripts.
  - Public routes stay flat (`/tools/<slug>`), resolved by `import.meta.glob('../tools/*/*/meta.ts', { eager: true })` in `frontend/src/registry/index.ts`.
  - App shell includes `BrandLogo` (Modular Nexus mark matching `frontend/public/favicon.svg`), `Footer` (`Quick jump` + tool count + local-privacy note), `CommandSearch` (`Cmd/Ctrl+K`, `/` shortcut), and `DashboardPage` URL filters (`?q=&category=&mode=local|server`).
- **Backend (`backend/`, Fastify 5 API + BullMQ worker):**
  - Workspace package `@rhea/backend` (`pnpm-workspace.yaml`: `frontend`, `shared`, `backend`), wired via ESLint boundaries (`eslint.config.js`) and Vite `/api` dev proxy → `http://127.0.0.1:3000`.
  - Live routes: `GET /api/v1/hello` (`?name=` Zod-validated) and `GET /api/v1/health`, plus RFC 9457 `application/problem+json` error/404 handlers (with `code` via `HttpProblem`), `trustProxy: true`, `esbuild` bundler (`backend/scripts/build.mjs`, entrypoints `server` + `worker`).
  - **Media Downloader backend (2026-12-01, `docs/agent/17-media-downloader.md`, D22–D26):** user chose Redis + BullMQ worker, Prisma 7 + `tools_db` now, and Deno for YouTube. yt-dlp runs only in the `worker` container behind an in-process SSRF egress proxy; off by default (`MEDIA_DOWNLOADER_ENABLED`). Frontend page `/tools/media-downloader` (tokens in memory only, no remote thumbnails because of CSP). Verified end-to-end locally in Docker; server deploy + Cloudflare Access still pending.
  - **Local dev = `deploy/docker-compose.dev.yml` (D32, replaced `docker-compose.local.yml`):** Vite HMR on `127.0.0.1:5173`, `tsx watch` API + `worker-dev` worker, throwaway MySQL/Redis, Compose Watch sync (`up --build --watch`). Git Bash gotcha: from a lowercase `/c/...` cwd buildx bake fails with `--allow=fs.read=...`; use `(cd "$(pwd -W)" && docker compose ...)` (`09` #24b).
  - Prisma client is generated into git-ignored `backend/src/generated/` (`typecheck`/`build` run `prisma generate`). `prisma migrate diff --from-migrations` needs a shadow DB; diff against the previous schema file instead (`backend/README.md`). `prisma`'s npm `latest` tag is an 8.0 RC — stay on `^7`.
  - BullMQ 6 accepts a raw ioredis instance; Worker/QueueEvents connections need `maxRetriesPerRequest: null`, API producers use fail-fast connections (`infra/redis.ts`).
- **Deployment & CI (`deploy/`, `.github/workflows/ci.yml`):**
  - `frontend/Dockerfile` (`tools-gateway` nginx) + `backend/Dockerfile` (3-stage non-root `node:24-alpine` running `node dist/server.js`).
  - `deploy/docker-compose.yml`: default starts `tools-gateway` (`0.0.0.0:2222:80` only) + `backend` (zero host ports); Phase 5 `redis` + `worker` sit behind `--profile worker`.
  - `deploy/nginx.conf`: enables `/api/` reverse proxy with Docker DNS `resolver 127.0.0.11`, gzip for `text/javascript` (`.mjs` workers) + `application/wasm`, and `Content-Security-Policy` pinning the `frontend/index.html` theme script SHA-256 hash.

---

## 2. Explicit User Preferences & Guardrails
- **Keep extra logo assets in `frontend/public/`:** The user chose the Modular Nexus icon (`favicon.svg`, formerly `icon-7-modular-nexus.svg`) and explicitly asked to keep the remaining `icon-*.svg` variants and `favicon.svgBAK` intact for future purposes — **never delete them as cleanup**.
- **Large reference datasets belong in `.json` files, not `logic.ts`:** E.g., `http-mime-reference` stores all **96 HTTP status codes** in `http-status-codes.json` and all **2,754** IANA official (2,392) + de-facto server (362) media types in `mime-types.json` loaded dynamically via `import('./mime-types.json')`.
- **Visual live previews on PDF tools:** Document-editing PDF tools (`pdf-page-organizer`, `pdf-splitter`, `pdf-watermark-numbers`, `pdf-merger`, `pdf-to-image`, `image-to-pdf`, `pdf-metadata-editor`, `invoice-pdf-generator`) MUST show real live previews via `@/lib/pdf-thumbnails` (locally bundled `pdfjs-dist` + `pdf.worker.min.mjs`, zero CDN URLs) or live sheet previews.
- **Syntax-highlighted code UI:** Always use lazy `@/components/tool-kit/CodeEditor` for structured data/code/markup (`json`, `sql`, `xml`, `html`, `yaml`, `toml`, `csv`, `typescript`, `javascript`, `markdown`, `env`, `css`); keep `CodeTextarea` only for plain prose/text.
- **No unsolicited git actions or DB/network boundary breaks:** Never commit/push/deploy unless asked; never touch the host `minecraft` MySQL database (`tools_db` / `tools_user` only); never bind containers on `0.0.0.0`.

---

## 3. UI & Engineering Gotchas Solved in Prior Sessions
- **Search inputs with leading icons:** Use a flex container (`flex h-9 items-center gap-2 ... focus-within:ring-[3px] ...`, matching `CommandInput` / `http-mime-reference`) — never `absolute` left icons that collide with placeholder/text.
- **Aligned card footers:** Use `<Separator />` inside `mt-auto flex flex-col gap-3` instead of ad-hoc `border-t pt-*` margins.
- **Calculator split-pane layouts:** Wrap multi-column calculators (`discount-tax-calculator`) in `<SplitPane className="items-start">` and stack `<Label>` above full-width `<SelectTrigger className="w-full">` instead of squeezing inline horizontal select rows inside form columns.
- **Command palette scroll reset:** `CommandSearch` uses `useLayoutEffect` + `requestAnimationFrame` resetting `listRef.current.scrollTop = 0` when `query` or `open` changes because `cmdk` mutates DOM order and calls `scrollIntoView`.
- **Wildcard field editing (`cron-generator`):** `sanitizeCronFieldInput` replaces `'*'` on keystroke instead of appending (`*5`), while preserving `'*/'` for step intervals (`*/15`).
- **Dates & leap-year clamping (`date-calculator`):** Use clamped month-anchor arithmetic in pure UTC so end-of-month spans like `2024-01-31` → `2025-03-02` never produce negative days.
- **Code & lint strictness:** ESLint runs `react-hooks` Compiler rules (`set-state-in-effect` is an error — derive with `useMemo` or update in event handlers, init dates lazily via `useState(() => ...)`), `@typescript-eslint/strict` (no `!` non-null assertions in `*.test.ts`, no inferrable type annotations on literals), `erasableSyntaxOnly` (no TS `enum` or parameter properties).
- **Windows / pnpm 12 / Tailwind v4 / Docker environment:**
  - Invoke `pnpm.cmd` in Windows PowerShell; run `pnpm.cmd install` / `pnpm.cmd add` outside sandbox; keep `allowBuilds: { esbuild: false }` in `pnpm-workspace.yaml` (never blanket-approve optional scripts).
  - `@source "./**/*.{ts,tsx}";` in `frontend/src/index.css` ensures Tailwind v4 scans newly added `<category>/<slug>/` folders during `pnpm dev`.
  - `@rhea/shared` exports raw TS source (`./src/index.ts`), so `backend/scripts/build.mjs` bundles `@rhea/shared` inline with `esbuild` while marking npm dependencies external.
  - Modifying the inline theme script in `frontend/index.html` invalidates `deploy/nginx.conf`'s CSP `'sha256-...'` hash — recompute with LF line endings and update every `add_header Content-Security-Policy` line in `deploy/nginx.conf`.
  - Validate Compose on Windows via `"C:\Program Files\Docker\Docker\resources\cli-plugins\docker-compose.exe" -f deploy/docker-compose.yml config --quiet` if `docker compose` CLI shim isn't wired; runtime container checks (`05` §6) are still pending on the Linux VPS.

---

## 4. Next Planned Milestones (Not Started Yet)
1. **Live server deployment check (`05` §6 + §8):** `docker compose -f deploy/docker-compose.yml --profile worker up -d --build` on the Linux server; verify gateway, backend, `migrate` (needs `tools_db` + `DATABASE_URL`), worker engine versions, CSP, real client IP, Cloudflare Tunnel, then the Media Downloader smoke check. Put `/api/v1/media-downloader/*` behind Cloudflare Access before enabling.
2. **Phase 4 Backend Expansion (`docs/agent/04-backend-and-database.md`):** chunked uploads (`POST /api/v1/uploads/init`, `PATCH /api/v1/uploads/:id/chunk`), magic-byte validation, and fast `server-sync` tools (`sharp` batch images, `qpdf`, SSRF-safe HTTP/DNS/SSL inspector — reuse `infra/net-guard` + `egress-proxy`) using `apiFetch` + `@tanstack/react-query` on frontend. Media Downloader frontend page (`server-async`, polling `GET /jobs/:id`).
3. **Phase 5 Heavy Workers:** worker profile now exists (Media Downloader); add queues for PDF/OCR/FFmpeg conversion, SSE job progress.
4. **Remaining Category Backlogs:** `media` and `ai` tool categories (`06-roadmap-and-tasks.md`), URL search params for bookmarkable tool options, and ESLint `RuleTester` tests for `eslint-rules/tool-boundaries.js`.
5. **User-requested backlog (2026-12-01):** 14 browser tools BUILT 2026-12-02; URL shortener BUILT 2026-12-02 (D33); the remaining 8 (background remover, upscaler, OCR, PDF↔DOCX, PDF compressor, temporary file storage) are still to do — of 23 tools listed in `docs/agent/06-roadmap-and-tasks.md` § "Backlog — requested 2026-12-01" (API request builder/response viewer, SQL→entity, schema visualizer, JS/TS playgrounds, merge-conflict helper, secret scanner, PII detector, AES/RSA, PDF form filler/signature, image→SVG, perspective corrector, background remover, upscaler, PDF↔DOCX, PDF compressor, URL shortener, temporary file storage, document/image OCR). The user asked to keep them as to-dos; build only when asked.
