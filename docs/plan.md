# 06 — Roadmap, Acceptance Criteria & Tool Backlog

Keep the checkboxes current. When you finish an item, tick it here and update `AGENTS.md` §1.

---

## Phase 1: Platform Foundation ✅ (implemented)

### Core deliverables
- [x] Standard pnpm workspace monorepo: root `package.json` (`pnpm -r` scripts, TypeScript + ESLint
      devDeps), root `eslint.config.js` + `eslint-rules/`, `tsconfig.base.json`, `scripts/`;
      packages `shared/` (`@rhea/shared`) and `frontend/` (`@rhea/frontend`).
- [x] Vite 8 + React 19 + TypeScript 6 (strict) + Tailwind CSS v4 (`@tailwindcss/vite`) + shadcn/ui + `@/*` alias.
- [x] ESLint flat config with tool-isolation rule (`local/tool-boundaries`), `@/tools` ban, and `shared/` purity.
- [x] Vitest + Testing Library + jsdom (setup with polyfills).
- [x] App shell: collapsible sidebar + mobile drawer, top bar, zero-FOUC theme (`system`/`light`/`dark`),
      ⌘K command palette, Settings (export/import JSON, clear recents).
- [x] Zustand persisted preferences (`favorites`, `recentTools` ≤ 8, `theme`, `sidebarCollapsed`), Zod-validated.
- [x] `import.meta.glob` auto-registry + integrity test.
- [x] TanStack Router tree (`/`, `/category/$category`, `/tools/$slug`, 404) with `ToolErrorBoundary` + `Suspense`.
- [x] Tool-kit: `ToolPageShell`, `ToolErrorBoundary`, `ToolSkeleton`, `CopyButton`, `SplitPane`,
      `CodeTextarea`, `FileDropzone` (+ `ExecutionModeBadge`, `FavoriteButton`).
- [x] `scripts/create-tool.mjs` (`pnpm create-tool`).
- [x] Starter tools: `json-formatter`, `base64-codec`, `password-generator`.
- [x] Deployment files: `frontend/Dockerfile`, `deploy/nginx.conf`, `deploy/docker-compose.yml`, READMEs.

### Phase 1 acceptance checklist (re-run after any platform change)
1. [x] `pnpm install` (root) exits 0.
2. [x] `pnpm typecheck` exits 0.
3. [x] `pnpm lint` exits 0 and flags planted cross-tool / meta / logic / shell violations.
4. [x] `pnpm test` passes (110 tests: starter tools, tool-kit, store, registry, app integration).
5. [x] `pnpm build` exits 0 and `frontend/dist/assets/` has `json-formatter-*.js`, `base64-codec-*.js`, `password-generator-*.js`.
6. [x] `pnpm create-tool demo-test --name "Demo Test" --category developer` produces a folder that
       passes all checks (deleted afterwards).

### Open follow-ups from Phase 1
- [ ] **Build and run the Docker stack** on a machine with Docker daemon running and do `05` §6 checks.
- [x] Add a Content-Security-Policy to `deploy/nginx.conf` (pinned SHA-256 hash for inline theme script).
- [ ] Commit the current working tree when ready.
- [x] Add CI running `pnpm check` + Compose validation + `frontend` & `backend` Docker builds (`.github/workflows/ci.yml`).
- [ ] Add a `RuleTester` suite for `eslint-rules/tool-boundaries.js` (`11` §8).
- [ ] Optional: consider `zod/mini` in the shell if the entry chunk size matters (currently ~103 KB gzip; budgets in `14` §2).

---

## Phase 2: Core browser developer & productivity tools ✅ (implemented)

All `executionMode: 'browser'`. Build each with `pnpm create-tool <slug> --name "…" --category <cat>`
and follow `03-tool-development.md`. Suggested slugs:

### Developer (`--category developer`) ✅ (16 implemented)
- [x] `jwt-decoder` — JWT Decoder (Base64URL header/payload + color-coded segments)
- [x] `url-codec` — URL Encoder/Decoder + query-string parser
- [x] `html-entity-codec` — HTML Entity Encoder/Decoder
- [x] `hash-generator` — Web Crypto SHA-1/256/384/512 (text + file via `FileDropzone`)
- [x] `regex-tester` — Regex flags, match highlighting, capture groups
- [x] `text-diff` — Line/word diff checker
- [x] `sql-formatter` — SQL Formatter (`sql-formatter` + `CodeEditor`)
- [x] `markdown-previewer` — Sanitized Markdown Previewer (`CodeEditor` + `DOMPurify`)
- [x] `xml-formatter` — XML Formatter & validator (`DOMParser` + `CodeEditor`)
- [x] `cron-generator` — Cron Expression Generator & human-readable schedule preview
- [x] `data-format-converter` — JSON ↔ YAML ↔ TOML ↔ CSV (`CodeEditor`)
- [x] `json-to-schema` — JSON to TypeScript / Zod Schema (`CodeEditor`)
- [x] `env-formatter` — `.env` Formatter & Inspector (`CodeEditor`)
- [x] `string-escape` — String Escape / Unescape utility
- [x] `number-base-converter` — BigInt Number Base Converter (bin/oct/dec/hex)
- [x] `docker-run-to-compose` — `docker run` to `docker-compose.yml` (`CodeEditor`)

### Productivity (`--category productivity`) ✅ (15 implemented)
- [x] `word-counter` — Word, Character & Reading Time Counter (+ keyword density)
- [x] `text-cleaner` — Text Cleaner (trim, collapse spaces, blank lines, pure HTML/diacritic/non-ASCII strip)
- [x] `case-converter` — Case Converter (9 cases incl. camelCase, PascalCase, snake_case, kebab-case, CONSTANT_CASE)
- [x] `duplicate-line-remover` — Duplicate Line Remover & Frequency Counter
- [x] `list-sorter` — List Sorter & Manipulator (A–Z, natural, length, reverse, CSPRNG shuffle, prefix/suffix/quotes)
- [x] `find-and-replace` — Bulk Find & Replace (plain text + Web Worker ReDoS-guarded regex & capture groups)
- [x] `markdown-table-generator` — Markdown Table Generator (interactive grid + CSV/TSV import → Markdown/HTML/CSV `CodeEditor`)
- [x] `timestamp-converter` — Timestamp & Timezone Converter (live Unix clock + IANA timezones)
- [x] `date-calculator` — Date & Duration Calculator (UTC date diff, business days, add/subtract & exact age)
- [x] `unit-converter` — Unit Converter (Length, Mass, Temperature, SI/IEC Data Storage, Speed, Area, Time)
- [x] `percentage-calculator` — Percentage Calculator (4 live cards incl. % change & reverse percentage)
- [x] `discount-tax-calculator` — Discount & Tax Calculator (stacked discounts + tax-exclusive/inclusive)
- [x] `loan-calculator` — Loan / Mortgage (CSV amortization) & Compound Interest Calculator
- [x] `pomodoro-timer` — Pomodoro Timer (`document.title` countdown + Web Audio chime) & Focus Stopwatch
- [x] `local-scratchpad` — Local Scratchpad (multi-tab Markdown `CodeEditor` / plain text, Zod `tools:scratchpad:v1`, 500 KB cap)

**Platform work in Phase 2**:
- [x] Reusable options bar components (`OptionsBar`, `SelectOption`, `ToggleOption`) + lazy CodeMirror 6 `CodeEditor`.
- [ ] URL search params for tool options (`08-recipes.md` §8) for bookmarkable configurations.

---

## Phase 3: Generators & browser-side media / light PDF

- [x] **Generators & Security (`--category generators`, 12 tools implemented):**
  - [x] `passphrase-generator` — Diceware Passphrase Generator
  - [x] `uuid-generator` — UUID v4/v7, ULID & NanoID Generator + Inspector
  - [x] `random-generator` — Cryptographic Random Number, String, Coin & Dice Generator
  - [x] `qr-code-tool` — QR Code Generator (SVG/PNG) & Local Image Scanner
  - [x] `barcode-generator` — Barcode Generator (Code128, EAN-13, UPC, Code39, ITF)
  - [x] `totp-authenticator` — RFC 6238 TOTP / 2FA Code Tester (Web Crypto)
  - [x] `auth-header-generator` — Basic Auth, Prefixed API Keys & HMAC-SHA256 Signatures
  - [x] `mock-data-generator` — Lorem Ipsum & Structured Mock Data (JSON/CSV/SQL)
  - [x] `color-palette-generator` — Color Picker, Converter (HEX/RGB/HSL/HSV/OKLCH), Harmonies & 50–950 Scale
  - [x] `wcag-contrast-checker` — WCAG 2.1 AA/AAA Contrast Checker & Accessible Shade Suggester
  - [x] `css-visual-generator` — CSS Gradient, Box Shadow & Border Radius Builder (+ Tailwind)
  - [x] `keypair-generator` — Web Crypto RSA / ECDSA / Ed25519 PEM Keypair Generator
- [x] **Image (`--category image`, 11 tools implemented):**
  - [x] `image-resizer` — Image Resizer (pixels / percentage + aspect-ratio lock)
  - [x] `image-cropper` — Image Cropper & Rotator (aspect presets, 90° rotate, flip H/V)
  - [x] `image-compressor` — Image Compressor (quality, max-dimension cap & batch savings)
  - [x] `image-format-converter` — Image Format Converter (PNG/JPEG/WebP, pure 24/32-bit BMP & SVG rasterizer)
  - [x] `image-to-base64` — Image ↔ Base64 / Data URI Converter (+ HTML & CSS `CodeEditor` snippets)
  - [x] `favicon-generator` — Favicon & App Icon Generator (binary `favicon.ico`, PNGs, `site.webmanifest`, `.zip`)
  - [x] `exif-viewer-stripper` — EXIF Metadata Viewer & One-Click Canvas Stripper (`exifr` + GPS alert)
  - [x] `image-color-picker` — Image Pixel Color Picker (zoomed loupe) & Median-Cut Dominant Palette
  - [x] `image-watermark` — Image Watermark Tool (text / logo, corners, center & diagonal tiled grid)
  - [x] `svg-optimizer` — SVG Optimizer & Safe Isolated Blob Viewer
  - [x] `aspect-ratio-calculator` — Aspect Ratio Calculator (GCD reduction, proportional solver & presets)
- [x] **Network & Sysadmin (`--category network`, 7 browser tools implemented):**
  - [x] `cidr-subnet-calculator` — IPv4 / CIDR Subnet Calculator + Capped Subnet Splitter
  - [x] `ipv6-converter` — IPv6 Address Compressor & Expander (strict RFC 5952 + BigInt ranges)
  - [x] `chmod-calculator` — Linux `chmod` Permissions Calculator (3×3 rwx + setuid/setgid/sticky)
  - [x] `http-mime-reference` — HTTP Status Code (1xx–5xx) & Bidirectional MIME Type Reference
  - [x] `x509-cert-parser` — X.509 PEM Certificate Parser (pure ASN.1 DER + SHA-256 fingerprint)
  - [x] `user-agent-parser` — User-Agent Inspector (Browser, Engine, OS, Device & CPU)
  - [x] `bandwidth-calculator` — Bandwidth & File Transfer Time Calculator (SI/IEC + overhead)
- [x] **Light PDF (`--category pdf`, 8 browser tools implemented via on-demand `pdf-lib` & `pdfjs-dist`):**
  - [x] `pdf-merger` — PDF Merger (`%PDF-` validation, drag-and-drop & keyboard reorder)
  - [x] `pdf-splitter` — PDF Splitter & Page Extractor (custom ranges & N-page `.zip` chunks)
  - [x] `pdf-page-organizer` — PDF Page Rotator & Deleter (90°/180°/270°, reorder & last-page guard)
  - [x] `image-to-pdf` — Image to PDF Converter (PNG/JPEG, A4/Letter/Fit, orientation & margins)
  - [x] `pdf-to-image` — PDF to Image Converter (local Vite `pdf.worker.min.mjs`, PNG/JPEG, 1x–2x, `.zip`)
  - [x] `pdf-watermark-numbers` — PDF Watermark & Page Numbers (diagonal/centered WinAnsi stamp & numbering)
  - [x] `pdf-metadata-editor` — PDF Metadata Viewer, Editor & One-Click Stripper (+ `CodeEditor` JSON view)
  - [x] `invoice-pdf-generator` — Simple Invoice / Receipt PDF Generator (multi-currency, discount, tax)

---

## Phase 4: Backend API + aaPanel MySQL 8 (`backend/`)

Spec: `04-backend-and-database.md`. Integration steps: `04` §5. Prompt: `docs/prompts/START-PHASE-4.md`.
- [x] Starter Fastify 5 `@rhea/backend` workspace package (`GET /api/v1/health`, `GET /api/v1/hello`, `trustProxy`, Zod env & query validation, RFC 9457 `application/problem+json` error/404 handler, ESLint monorepo boundaries, Vite `/api` dev proxy, Vitest suite, `esbuild` bundle).
- [x] Production Docker & Gateway wiring (`backend/Dockerfile`, `.dockerignore`, active `backend` + opt-in `--profile worker` in `deploy/docker-compose.yml`, same-origin `/api/` reverse proxy + `.mjs` gzip + CSP in `deploy/nginx.conf`, `.github/workflows/ci.yml`).
- [x] Add Prisma 7 + `@prisma/adapter-mariadb` → aaPanel MySQL 8 `tools_db` (first table: `media_download_jobs`; `migrate` compose service).
- [x] Rate limiting (`@fastify/rate-limit`, Redis-backed; real client IP via nginx `CF-Connecting-IP`).
- [x] **Media Downloader backend** (`17-media-downloader.md`): inspect/jobs/file/cancel API, yt-dlp worker, SSRF egress proxy, BullMQ + Redis, expiry/crash recovery, Docker `worker`/`migrate` targets.
- [x] Media Downloader frontend page (`media/media-downloader`, `server-async`): inspect, format picker, audio conversion, subtitles, job polling, save/cancel/delete.
- [x] Media Downloader verified end-to-end locally in Docker (then `docker-compose.local.yml`; now `docker-compose.dev.yml`, D32).
- [ ] Media Downloader: verify on the server (`05` §8) and protect with Cloudflare Access.
- [ ] Chunked uploads (10–20 MB) and magic-byte validation.
- [ ] Fast sync tools: `sharp` batch images, `qpdf`, HTTP header / DNS / SSL inspector.

## Phase 5: Heavy processing & BullMQ workers
- Enable the `worker` profile (`redis:7-alpine` + BullMQ worker + `/data/tmp` volume + 15-min TTL cleanup).
- SSE job progress (`GET /api/v1/jobs/:id/events`), Cloudflare Access protection.
- Tools: PDF compressor (Ghostscript), PDF → image (Poppler), image → PDF, OCR (Tesseract),
  video/audio converter (FFmpeg). (Media downloader backend: done, see Phase 4.)

## Phase 6: AI & advanced
- Proxied LLM utilities, optional passkey/OAuth sync, optional hardware transcode passthrough (`/dev/dri`).

## Backlog — requested 2026-12-01 (to do, not started)

Proposed slug · category · execution mode — approach notes. Confirm scope with the user before
building; re-check licenses and bundle budgets (`14`) for anything with a model or WASM engine.

### Browser tools (`executionMode: 'browser'`) — all 14 built 2026-12-02 (see `10` D28–D30)
- [x] `api-request-builder` · developer — compose method/URL/headers/body, send with `fetch`, show status/headers/timing. Browser CORS limits it to CORS-enabled APIs; a server-side proxy would need `infra/safe-fetch.ts` SSRF rules + rate limits.
- [x] `api-response-viewer` · developer — paste a raw HTTP response (status line + headers + body); headers table, pretty JSON/XML via `CodeEditor`, collapsible tree. Differentiate from `json-formatter`.
- [x] `sql-to-entity-generator` · developer — parse `CREATE TABLE` DDL → TypeScript interfaces, Zod, Prisma models, TypeORM, Java/C# classes (`CodeEditor`).
- [x] `database-schema-visualizer` · developer — DDL / Prisma schema → ER diagram (SVG export); lazy-load the layout engine (dagre/elk).
- [x] `javascript-playground` · developer — run code in a sandboxed `<iframe sandbox="allow-scripts">` (opaque origin) with console capture and timeouts; never `eval` in the app origin. Check CSP (`frame-src`/`blob:`).
- [x] ~~`typescript-playground`~~ · developer — **built 2026-12-02, removed 2026-12-02 at the user’s request (`10` D31)**. Was: same sandbox; transpile with a lazily loaded compiler (sucrase/esbuild-wasm/`typescript` — mind the size), show emitted JS + diagnostics.
- [x] `secret-scanner` · developer — rule set (AWS/GCP/GitHub/Stripe/Slack/JWT/private keys…) + entropy check, masked findings, line numbers; ReDoS-safe Web Worker (pattern from `find-and-replace`).
- [x] `pii-detector` · productivity — emails, phones, card numbers (Luhn), IBAN (mod 97), national IDs, IPs; highlight + one-click redaction; 100% local.
- [x] `aes-encryption` · generators — Web Crypto AES-GCM with PBKDF2/Argon2-style key derivation, random salt/IV, self-describing base64 output; decrypt mode with clear auth-failure errors.
- [x] `rsa-encryption` · generators — Web Crypto RSA-OAEP (SHA-256) with PEM import (compatible with `keypair-generator`); explain the small payload limit (hybrid RSA+AES for larger data).
- [x] `pdf-form-filler` · pdf — list AcroForm fields with `pdf-lib` (lazy), fill/flatten, live preview via `@/lib/pdf-thumbnails`.
- [x] `pdf-signature` · pdf — draw/type/upload a signature image and place it on pages (`pdf-lib`). Visual signature only — state clearly it is not a cryptographic (PAdES) signature.
- [x] `image-to-svg` · image — raster → vector tracing (potrace/imagetracer, WASM or JS, lazy), color count / smoothing options, SVG preview via the `svg-optimizer` safe viewer pattern.
- [x] `image-perspective-corrector` · image — drag 4 corners, compute a homography, warp on canvas (pure TS math in `logic.ts`), export PNG/JPEG.

### Heavy / model-based (decide browser vs server per tool)
- [ ] `background-remover` · image — browser ONNX/WebGPU segmentation model (large, lazy-loaded, check license — some popular packages are AGPL) or a `worker` job (rembg). Prefer browser for privacy if size is acceptable.
- [ ] `image-upscaler` · image — Real-ESRGAN-class model via ONNX Runtime Web/WebGPU (slow on CPU, large model) or a `worker` job; cap input size.
- [ ] `ocr` (Document / Image OCR) · image or pdf — images: `tesseract.js` in the browser (WASM core + language data **self-hosted**, no CDN; lazy-loaded, a few MB per language) for privacy; scanned/multi-page PDFs: `server-async` worker job with Tesseract / `ocrmypdf` (searchable PDF output). Language picker, copy/download text. Overlaps the Phase 5 "OCR (Tesseract)" item.

### Server tools (`executionMode: 'server-async'`, reuse the BullMQ worker + storage + job API from `17`)
- [ ] `pdf-to-docx` · pdf — LibreOffice headless or `pdf2docx` (Python) in the worker image; set expectations about layout fidelity. Needs chunked uploads (Phase 4).
- [ ] `docx-to-pdf` · pdf — LibreOffice headless (`soffice --headless --convert-to pdf`) in the worker, no network, per-job temp profile. Needs uploads + magic-byte validation.
- [ ] `pdf-compressor` · pdf — Ghostscript `-dSAFER` presets (screen/ebook/printer) in the worker (already listed under Phase 5).

### Server tools with persistent data (`executionMode: 'server-sync'`, new DB tables + public routes)
- [x] `url-shortener` · network — **built 2026-12-02** (`10` D33; backend `backend/src/modules/url-shortener/`, nginx `location /s/`, `URL_SHORTENER_ENABLED`). Follow-ups: put `/api/v1/url-shortener/*` behind Cloudflare Access on the server before enabling; optional purge of long-expired rows. Original spec: `short_links` table (code, target, created/expiry, click count, owner token hash); create via API, redirect via a **server-side** route (e.g. `/s/:code` → new nginx `location` to the backend, 302, `Referrer-Policy`). Only `http(s)` targets, no self-referencing loops, optional expiry. Abuse risk: a public shortener on your domain attracts phishing/spam — keep creation behind Cloudflare Access, rate-limit, allow owner deletion.
- [ ] `temporary-file-storage` · productivity — upload (chunked, Cloudflare 100 MB per-request cap), get an unguessable share link with expiry (1 h – 7 d), optional password and download limit, auto-delete on expiry. Always serve as `Content-Disposition: attachment` + `nosniff` (never inline HTML/SVG), storage quota, no indexing. Abuse risk (malware/illegal file hosting) — creation behind Cloudflare Access; consider ClamAV scanning in the worker. Reuses `MediaStorage` (S3-ready) and the job/token patterns.

Shared prerequisite for the server tools: chunked uploads + magic-byte validation (Phase 4 open item),
a generic job/file flow (generalise the Media Downloader job API rather than copying it), and the
worker image growing LibreOffice/Ghostscript (watch image size; consider a separate worker target).
