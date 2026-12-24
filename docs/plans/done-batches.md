# Rhea — Finished batches (archive)

> Full text of finished batches, moved out of [`docs/plan.md`](../plan.md) to keep it short. `plan.md` keeps one line per finished batch plus the most recent finished batch in full. Nothing here is edited after archiving; later changes are recorded in [`docs/decisions.md`](../decisions.md).
>
> Phases 1–4 were tracked in the old roadmap (`docs/agent/06-roadmap-and-tasks.md`) before the 2026-12-17 restructure (D34). Each subsection of that roadmap became one batch below; the lines under it are the roadmap's own text. Tool counts are as written then; [`AGENTS.md`](../../AGENTS.md) §1 holds the current ones.

---

## Phase 1: Platform foundation

### Batch 1.1

**Batch 1.1 — Platform foundation: workspace, shell, registry, tool-kit and starter tools**

#### Core deliverables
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

#### Phase 1 acceptance checklist (re-run after any platform change)
1. [x] `pnpm install` (root) exits 0.
2. [x] `pnpm typecheck` exits 0.
3. [x] `pnpm lint` exits 0 and flags planted cross-tool / meta / logic / shell violations.
4. [x] `pnpm test` passes (110 tests: starter tools, tool-kit, store, registry, app integration).
5. [x] `pnpm build` exits 0 and `frontend/dist/assets/` has `json-formatter-*.js`, `base64-codec-*.js`, `password-generator-*.js`.
6. [x] `pnpm create-tool demo-test --name "Demo Test" --category developer` produces a folder that
       passes all checks (deleted afterwards).

### Batch 1.2

**Batch 1.2 — Phase 1 follow-ups: CSP and CI**

#### Open follow-ups from Phase 1
- [x] Add a Content-Security-Policy to `deploy/nginx.conf` (pinned SHA-256 hash for inline theme script).
- [x] Add CI running `pnpm check` + Compose validation + `frontend` & `backend` Docker builds (`.github/workflows/ci.yml`).

The open follow-ups from the same list moved to [`docs/plan.md`](../plan.md): the Docker stack checks (Batch 4.5), the `RuleTester` suite (Batch P.2) and `zod/mini` (Later).

---

## Phase 2: Core browser developer & productivity tools

### Batch 2.1

**Batch 2.1 — Developer tools**

All `executionMode: 'browser'`. Build each with `pnpm create-tool <slug> --name "…" --category <cat>`
and follow `docs/design/tools.md`. Suggested slugs:

#### Developer (`--category developer`) ✅ (16 implemented)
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

### Batch 2.2

**Batch 2.2 — Productivity tools**

#### Productivity (`--category productivity`) ✅ (15 implemented)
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

### Batch 2.3

**Batch 2.3 — Options bar components and the lazy `CodeEditor`**

**Platform work in Phase 2**:
- [x] Reusable options bar components (`OptionsBar`, `SelectOption`, `ToggleOption`) + lazy CodeMirror 6 `CodeEditor`.

The open item from the same list (URL search params) moved to Batch P.3 in [`docs/plan.md`](../plan.md).

---

## Phase 3: Generators & browser-side media / light PDF

### Batch 3.1

**Batch 3.1 — Generators & Security tools**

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

### Batch 3.2

**Batch 3.2 — Image tools**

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

### Batch 3.3

**Batch 3.3 — Network & Sysadmin tools**

- [x] **Network & Sysadmin (`--category network`, 7 browser tools implemented):**
  - [x] `cidr-subnet-calculator` — IPv4 / CIDR Subnet Calculator + Capped Subnet Splitter
  - [x] `ipv6-converter` — IPv6 Address Compressor & Expander (strict RFC 5952 + BigInt ranges)
  - [x] `chmod-calculator` — Linux `chmod` Permissions Calculator (3×3 rwx + setuid/setgid/sticky)
  - [x] `http-mime-reference` — HTTP Status Code (1xx–5xx) & Bidirectional MIME Type Reference
  - [x] `x509-cert-parser` — X.509 PEM Certificate Parser (pure ASN.1 DER + SHA-256 fingerprint)
  - [x] `user-agent-parser` — User-Agent Inspector (Browser, Engine, OS, Device & CPU)
  - [x] `bandwidth-calculator` — Bandwidth & File Transfer Time Calculator (SI/IEC + overhead)

### Batch 3.4

**Batch 3.4 — Light PDF tools**

- [x] **Light PDF (`--category pdf`, 8 browser tools implemented via on-demand `pdf-lib` & `pdfjs-dist`):**
  - [x] `pdf-merger` — PDF Merger (`%PDF-` validation, drag-and-drop & keyboard reorder)
  - [x] `pdf-splitter` — PDF Splitter & Page Extractor (custom ranges & N-page `.zip` chunks)
  - [x] `pdf-page-organizer` — PDF Page Rotator & Deleter (90°/180°/270°, reorder & last-page guard)
  - [x] `image-to-pdf` — Image to PDF Converter (PNG/JPEG, A4/Letter/Fit, orientation & margins)
  - [x] `pdf-to-image` — PDF to Image Converter (local Vite `pdf.worker.min.mjs`, PNG/JPEG, 1x–2x, `.zip`)
  - [x] `pdf-watermark-numbers` — PDF Watermark & Page Numbers (diagonal/centered WinAnsi stamp & numbering)
  - [x] `pdf-metadata-editor` — PDF Metadata Viewer, Editor & One-Click Stripper (+ `CodeEditor` JSON view)
  - [x] `invoice-pdf-generator` — Simple Invoice / Receipt PDF Generator (multi-currency, discount, tax)

### Batch 3.5

**Batch 3.5 — The 14 browser tools requested 2026-12-01 (D28–D31)**

#### Backlog — requested 2026-12-01 (to do, not started)

Proposed slug · category · execution mode — approach notes. Confirm scope with the user before
building; re-check licenses and bundle budgets (`docs/design/performance-and-dependencies.md`) for anything with a model or WASM engine.

#### Browser tools (`executionMode: 'browser'`) — all 14 built 2026-12-02 (see D28–D30)
- [x] `api-request-builder` · developer — compose method/URL/headers/body, send with `fetch`, show status/headers/timing. Browser CORS limits it to CORS-enabled APIs; a server-side proxy would need `infra/safe-fetch.ts` SSRF rules + rate limits.
- [x] `api-response-viewer` · developer — paste a raw HTTP response (status line + headers + body); headers table, pretty JSON/XML via `CodeEditor`, collapsible tree. Differentiate from `json-formatter`.
- [x] `sql-to-entity-generator` · developer — parse `CREATE TABLE` DDL → TypeScript interfaces, Zod, Prisma models, TypeORM, Java/C# classes (`CodeEditor`).
- [x] `database-schema-visualizer` · developer — DDL / Prisma schema → ER diagram (SVG export); lazy-load the layout engine (dagre/elk).
- [x] `javascript-playground` · developer — run code in a sandboxed `<iframe sandbox="allow-scripts">` (opaque origin) with console capture and timeouts; never `eval` in the app origin. Check CSP (`frame-src`/`blob:`).
- [x] ~~`typescript-playground`~~ · developer — **built 2026-12-02, removed 2026-12-02 at the user’s request (D31)**. Was: same sandbox; transpile with a lazily loaded compiler (sucrase/esbuild-wasm/`typescript` — mind the size), show emitted JS + diagnostics.
- [x] `secret-scanner` · developer — rule set (AWS/GCP/GitHub/Stripe/Slack/JWT/private keys…) + entropy check, masked findings, line numbers; ReDoS-safe Web Worker (pattern from `find-and-replace`).
- [x] `pii-detector` · productivity — emails, phones, card numbers (Luhn), IBAN (mod 97), national IDs, IPs; highlight + one-click redaction; 100% local.
- [x] `aes-encryption` · generators — Web Crypto AES-GCM with PBKDF2/Argon2-style key derivation, random salt/IV, self-describing base64 output; decrypt mode with clear auth-failure errors.
- [x] `rsa-encryption` · generators — Web Crypto RSA-OAEP (SHA-256) with PEM import (compatible with `keypair-generator`); explain the small payload limit (hybrid RSA+AES for larger data).
- [x] `pdf-form-filler` · pdf — list AcroForm fields with `pdf-lib` (lazy), fill/flatten, live preview via `@/lib/pdf-thumbnails`.
- [x] `pdf-signature` · pdf — draw/type/upload a signature image and place it on pages (`pdf-lib`). Visual signature only — state clearly it is not a cryptographic (PAdES) signature.
- [x] `image-to-svg` · image — raster → vector tracing (potrace/imagetracer, WASM or JS, lazy), color count / smoothing options, SVG preview via the `svg-optimizer` safe viewer pattern.
- [x] `image-perspective-corrector` · image — drag 4 corners, compute a homography, warp on canvas (pure TS math in `logic.ts`), export PNG/JPEG.

The rest of that backlog (heavy/model-based and server tools) is under "Later" in [`docs/plan.md`](../plan.md).

### Batch 3.6

**Batch 3.6 — OCR: text and code from images and PDFs, in the browser ([tools.md](../design/tools.md), [security-and-privacy.md](../design/security-and-privacy.md) §8, [deployment.md](../design/deployment.md) §3, D35, D36)** *(owner request 2026-12-17; touches `deploy/nginx.conf`, so the CSP check needs the production compose file)*
  - **Files:** `frontend/src/tools/image/ocr/`; `frontend/package.json` + `pnpm-lock.yaml`; `frontend/vite.config.ts` (the `/ocr/` copy step only); `deploy/nginx.conf` (`location /ocr/` only); `frontend/src/lib/` (a page-text helper next to `pdf-thumbnails.ts`, if the text-layer path needs one, with tests); README catalog, `AGENTS.md` §1, this plan.
  - **Tasks:**
    - **Input:** one image (pick, drop or paste) or one PDF; PDF page thumbnails and a page range (at most 50 pages per run).
    - **OCR (D36):** English, Indonesian or both; Text and Code modes; preprocessing (grayscale, contrast, upscale, invert for dark screenshots, with an automatic default); progress per stage and per page; Cancel that really stops the work.
    - **Code mode:** leading indentation and line breaks survive; no dictionary rewriting of identifiers; curly quotes, ligatures and non-breaking spaces normalised; output in `CodeEditor` with a language picker (`plain` for shell).
    - **PDF text layer:** pages with embedded text can use it instead of OCR, and the output says which pages were OCR'd.
    - **Output:** editable text with page separators for PDFs, Copy and Download `.txt`, and a confidence, word and line summary with low-confidence pages flagged.
    - **Hosting (D36):** worker, core and `eng` / `ind` data under `/ocr/`, copied at build time, safe to cache across upgrades; `/ocr/` alone gets `'wasm-unsafe-eval'`; zero requests to other origins.
  - **Verify:**
    - **User path:** `/tools/ocr` in `pnpm dev`: a prose screenshot (English, Indonesian), a dark-theme code screenshot (indentation kept), a scanned PDF, a PDF with a text layer; Cancel mid-run, then run again; a wrong file type, an oversized file, an encrypted PDF, an image with no text; light and dark, a narrow viewport; DevTools Network shows no other origin.
    - **Gateway:** with `deploy/docker-compose.yml`, one OCR run without CSP violations; `curl -I` shows the `/ocr/` CSP on an `/ocr/` file and the unchanged app CSP on `/` (or "needs the server" if Docker isn't available).
    - **Tests:** `logic.test.ts` covers the indentation rebuild from word boxes, the code-mode normalisation, the upscale/canvas caps, the invert heuristic, the page-range parser and the summary, each with empty and malformed input.
    - The tool's chunk exists, tesseract.js and pdfjs stay out of the eager chunks, eager JS from `eager-size.mjs` grows only by the meta, the size of `dist/ocr/` is reported; `pnpm check` green.

### Batch 3.8

**Batch 3.8 — PDF Compressor: smaller PDFs in the browser, keeping the text or turning pages into images ([tools.md](../design/tools.md), [security-and-privacy.md](../design/security-and-privacy.md) §8, [performance-and-dependencies.md](../design/performance-and-dependencies.md), D60)** *(owner request 2026-12-17; browser only, buildable now)*
  - **Files:** `frontend/src/tools/pdf/pdf-compressor/` only (no new dependency expected: `pdf-lib`, `pdfjs-dist` and `@/lib/pdf-thumbnails` exist); README catalog, `AGENTS.md` §1, this plan.
  - **Tasks:**
    - **Input:** one PDF by drop or picker; 50 MiB like the other PDF tools; encrypted, broken and non-PDF files get a plain message; a page or pixel cap for "Pages as images" in the spirit of D38, recorded as a Builder's Call.
    - **Keep text mode (D60):** re-encodes the images inside the PDF at the preset's resolution and JPEG quality, and keeps an image's new version only when it is smaller; optional metadata removal; repacks the file. Text, links, bookmarks and form fields survive. Images it can't redo faithfully (for example CMYK, masks, unusual bit depths) stay as they are and are counted.
    - **Pages as images mode (D60):** every page rendered with pdf.js at the preset's resolution, saved as JPEG, page sizes unchanged; a warning before and after that text will no longer be selectable or searchable.
    - **Settings:** Small, Balanced and High quality presets (resolution + JPEG quality; the values are a Builder's Call) and an Advanced panel with both values.
    - **Result:** original and new size, percentage saved, images changed and skipped; a before/after preview of a chosen page via `@/lib/pdf-thumbnails`; download named `<name>-compressed.pdf`. A result that isn't smaller says "already compact" and offers no download.
    - **Working state:** progress by page or image, Cancel, and the page stays responsive on a 50 MiB file.
  - **Verify:**
    - **User path:** `/tools/pdf-compressor` in `pnpm dev`, with three files: a scanned or photo-heavy PDF, a text-only PDF, and a PDF with links, bookmarks and a form. For each mode and preset, download the result and open it: Keep text leaves text selectable and links, bookmarks and the form working; Pages as images is smaller with the warning shown; the text-only file reports "already compact" or a small saving honestly. Also an encrypted, a broken and a 51 MiB file; Cancel mid-run; light and dark mode; a narrow viewport; keyboard only.
    - **Through the gateway** (production image + `deploy/nginx.conf`): one compression in each mode with no CSP violation and no request leaving the origin.
    - **Tests:** `logic.test.ts` covers preset values, which images are eligible or skipped, the "keep only if smaller" rule, size and percentage maths (including a larger result and zero bytes), file-name cleanup, and the input caps, with empty and malformed input; a generated PDF fixture round-trip proves text and a link survive Keep text.
    - The tool's chunk exists, eager JS grows only by the meta, `pnpm check` green.

### Batch 3.9

**Batch 3.9 — Three browser tools: systemd unit builder, Terbilang (numbers to words), Audio trimmer ([tools.md](../design/tools.md), [security-and-privacy.md](../design/security-and-privacy.md) §8, [performance-and-dependencies.md](../design/performance-and-dependencies.md), D30, D66)** *(owner request 2026-12-18; browser only, buildable now)*
  - **Files:** `frontend/src/tools/network/systemd-unit-builder/`, `frontend/src/tools/productivity/terbilang/`, `frontend/src/tools/media/audio-trimmer/`; `frontend/src/components/tool-kit/` (the `ini` language: `languages/`, `code-languages.ts`, tests); `frontend/package.json` + `pnpm-lock.yaml` (the MP3 encoder); README catalog, `AGENTS.md` §1 (including golden rule 9's language list), this plan.
  - **Tasks:**
    - **`ini` language (D66 point 4):** sections, keys, values and `#`/`;` comments highlighted in `CodeEditor`; file-name detection for `.ini`, `.conf`, `.service`, `.timer`, `.socket`, `.path`; loaded lazily like the other stream parsers.
    - **systemd unit builder (D66 point 3):** `.service`, `.timer`, `.socket` and `.path` from a form; a hardening section with presets and a one-line explanation per option; schedule presets and an `OnCalendar` field that rejects what it can't parse; output in `CodeEditor` (`ini`), copy and download; the install commands; paste an existing unit to fill the form, keeping unknown keys and comments.
    - **Terbilang (D66 point 2):** Indonesian and English; currency word, decimals, negatives, three letter cases; up to the quadrillions with a plain message beyond; accepts `1.250.000,50` and `1,250,000.50` style input and says which it read; copy.
    - **Audio trimmer (D66 point 1):** open MP3, WAV, OGG, M4A (a plain message when this browser can't decode the file); a waveform with draggable start and end plus number fields; fade in and out; play the selection; export WAV and MP3 (bitrate choice); a pure-JS MP3 encoder loaded only when MP3 is chosen; size and duration caps recorded as a Builder's Call; progress and Cancel for long encodes; the page stays responsive.
  - **Verify:**
    - **User path** (`pnpm dev`, each tool at `/tools/<slug>`):
      - Build a hardened `.service` plus `.timer`, paste a real unit (e.g. `ssh.service`) back in and get the same keys out.
      - Terbilang: `1250000` → "satu juta dua ratus lima puluh ribu rupiah"; `11`, `100`, `1000`, `-0,5`; the English versions.
      - Audio: trim a 3-minute MP3 with fades, export both formats and play them in another player; an unsupported or broken file.
      - For all three: light and dark mode, 375 px, keyboard only.
    - **Through the gateway** (production image + `deploy/nginx.conf`): an MP3 export works with no CSP violation and no request leaving the origin.
    - **Tests:** each `logic.test.ts` with empty and malformed input:
      - systemd: unit rendering, parse-then-render round trip, `OnCalendar` validation;
      - Terbilang: a table of Indonesian and English cases including 0, the "se-" forms, 11–19, decimals, negatives, the maximum and beyond;
      - Audio: sample-range maths, fades, WAV header bytes, the caps.
      
      Plus a `code-editor.test.tsx` case for `ini`.
    - Each tool has its own chunk; the encoder is in a separate chunk loaded only on MP3 export; eager JS grows only by three metas (report the total); `pnpm check` green.

### Batch 3.7

**Batch 3.7 — Text to Image: a mini editor that turns styled text into a downloadable picture ([tools.md](../design/tools.md), [ui-ux-and-accessibility.md](../design/ui-ux-and-accessibility.md), [security-and-privacy.md](../design/security-and-privacy.md) §8, D16, D47)** *(owner request 2026-12-17)*
  - **Files:** `frontend/src/tools/image/text-to-image/` (including the font files and their licences, or a font package added with `pnpm --filter @rhea/frontend add`); `frontend/package.json` + `pnpm-lock.yaml` if a font package is used; README catalog, `AGENTS.md` §1, this plan.
  - **Tasks:**
    - **Editor (D47):** several text layers on one canvas; select, drag and arrow-key nudge (Shift for bigger steps), centre snapping guides, X/Y fields; a layer list (reorder, hide, duplicate, delete); undo/redo with buttons and `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`.
    - **Text styling, per layer:** multi-line text and emoji, font, size, weight, letter spacing, line height, alignment; solid or gradient fill; outline; shadow or glow; opacity; rotation.
    - **Background and canvas:** solid, gradient, transparent (checkerboard in the preview) or a local image (fit / fill); padding and corner radius; size presets (fit to text, 1080×1080, 1080×1920, 1200×630, 1500×500) and a custom size.
    - **Themes:** 8–10 one-click presets that restyle the selected layer and the background; every setting stays editable afterwards.
    - **Fonts (D47):** 6–8 OFL / Apache 2.0 fonts with Latin and Latin Extended (Indonesian), self-hosted, loaded only by this tool, ready before any draw or export; system font stacks stay available.
    - **Export:** PNG, JPEG (with quality), WebP at 1×/2×/3×; copy PNG to the clipboard; the file name follows the first line of text; pixel limits like D38 with a plain message.
  - **Verify:**
    - **User path:** `/tools/text-to-image` in `pnpm dev`: type "YOLO", apply three themes, add a second layer and drag it, undo and redo, export each format at 3× and open the files (fonts correct, transparent PNG really transparent); a local background image; copy to the clipboard; light and dark mode; a narrow viewport; keyboard only.
    - **Through the gateway** (production image + `deploy/nginx.conf`): fonts load and export without a CSP violation; no request leaves the origin.
    - **Tests:** `logic.test.ts` covers layout (line breaking, measuring stubs, fit-to-text sizes), the size and pixel caps, the history stack (undo past the start, redo after a new edit), theme application, file-name cleanup, and layer operations, each with empty and malformed input.
    - The tool's chunk exists, font files load only on `/tools/text-to-image`, eager JS grows only by the meta, `pnpm check` green.
    - **Gateway run, done 2026-12-24 (with Batch 3.10):** production image + `deploy/nginx.conf` on Docker Desktop (it had stopped starting containers on 2026-12-17; it works again). `/tools/text-to-image` loads its six same-origin `.woff2` files (Inter 400 and 700, Pacifico 400, Latin and Latin Extended) and only on that page; a 3× PNG export (1641 × 912 px) and Copy PNG work; no request leaves the origin; the only CSP violation is the one `script-src` `eval` report every page logs, which is Zod's `Function('')` probe in the shared chunk (caught, harmless, and it fires on the dashboard too). `deployment.md` §6 items 3 and 6–9 passed; the others need the Compose stack and stay in Batch 4.5.

### Batch 3.10

**Batch 3.10 — Photo Collage: a blank canvas to arrange, resize, trim, crop and style many photos ([batch-3.10-design.md](batch-3.10-design.md) §1–§10, §12, [tools.md](../design/tools.md), [security-and-privacy.md](../design/security-and-privacy.md) §8, D47–D51, D72)** *(owner request 2026-12-23; browser only, buildable now; Batch 3.11 adds captions, layouts, filters and the saved draft)*
  - **Files:** `frontend/src/tools/image/photo-collage/`; `frontend/src/lib/` (the shared editor helpers and their tests, design §2); `frontend/src/tools/image/text-to-image/` (switched to the shared helpers, no behaviour change); README catalog, `AGENTS.md` §1, this plan.
  - **Tasks:**
    - **Shared helpers (design §2, D72 point 6):** undo history, export planning and caps, canvas-to-file with the MIME check, clipboard copy, the safe file name and the image-file checks move to `frontend/src/lib/` (pure and DOM modules apart) with every test case; Text to Image uses them and behaves exactly as before.
    - **Document and photo store (§3):** photo layers with frame, crop, shape, flip and style; the frame and the crop always share one aspect ratio, so a photo is never stretched; pictures live outside the undo history and are released only when nothing uses them.
    - **Adding photos (§4):** picker, drag and drop, paste; header checks before decoding; upright phone photos; one downscale to the working size, the original never kept; HEIC and other files get plain messages; caps (§10).
    - **Editing (§5):** move, proportional resize, edge trim, rotate, flip, snapping with guides; multi-select, align, distribute; stacking; lock and hide; the layer list; number fields; shortcuts; Pointer Events with larger handles on touch.
    - **Crop (§6):** crop mode with pan, zoom, aspect presets and rectangle, rounded or ellipse shapes; reset; one undo step.
    - **Style (§7):** border, corner radius, shadow and opacity, every length scaled with the export.
    - **Canvas (§8):** size presets including A4 and 4×6 in, custom, swap, background, view zoom, Fit everything, Fill canvas.
    - **Export (§9):** as D51, with no EXIF or location data in the output and a line saying so.
  - **Verify:**
    - **User path:** design §12 "Batch 3.10" at `/tools/photo-collage` (twelve phone photos incl. EXIF-rotated, transparent PNG, GIF and HEIC; arrange, align, circle crop, rotate, border and shadow, undo a delete, Story + Fit everything, export three formats at 3× and show no EXIF, copy); light and dark mode, 375 px, keyboard only; then Text to Image's own user path again.
    - **Through the gateway** (production image + `deploy/nginx.conf`): an export with no CSP violation and no request leaving the origin.
    - **Tests:** design §12 (the 3.10 part), plus the moved `lib/` tests; report the decoded memory with 30 phone photos (§10).
    - The tool's chunk exists, eager JS grows only by the meta (no shared `lib/` code in the eager bundle), `pnpm check` green.
  - **Result (built 2026-12-24, not committed; Builder's Calls and the 30-photo memory numbers in D73):**
    - `pnpm check` green (frontend 1819 tests, backend 474 + 9 skipped). Eager JS 230.7 kB (230.4 kB before: one meta; still over the 220 kB budget, Batch P.1). Chunks: `photo-collage-*.js` 72.0 kB (22.9 kB gzip) and the shared `image-canvas-*.js` 7.1 kB (3.1 kB gzip), which both text-to-image and photo-collage import; nothing from `lib/` is eager.
    - **User path (Chromium, `pnpm dev`):** 17 files in (HEIC and non-pictures named, EXIF-rotated photo upright, transparent PNG), drag and drop, paste, gestures, align, circle crop, border and shadow, undo of a delete, Story + Fit everything, PNG, JPEG and WebP at 3× with no EXIF, XMP or GPS in the bytes and none in the site's EXIF viewer, Copy PNG, light and dark, 375 px, keyboard only; Text to Image's own path again.
    - **Gateway (production image + `deploy/nginx.conf`):** import, three 3× exports and Copy PNG work; no request leaves the origin; no CSP violation except the one every page logs (Zod's `Function('')` probe, see Batch 3.7).
    - **Not verified:** Safari, Firefox and a phone. The HEIC file was a synthetic header and the 12 MP photos were synthetic, not camera files.

### Batch 3.10.1

**Batch 3.10.1 — Photo Collage: the flip buttons show the right icons, and resizing snaps like moving (D74, [batch-3.10-design.md](batch-3.10-design.md) §5, [troubleshooting.md](../design/troubleshooting.md) #21c)** *(owner report 2026-12-24; small; build it before Batch 3.11, so captions get the same snapping)*
  - **Files:** `frontend/src/tools/image/photo-collage/` (panels, stage, the snapping maths, tests); `frontend/src/tools/image/image-cropper/index.tsx` (the same two icons); this plan.
  - **Tasks:**
    - **Flip icons (#21c):** in Photo Collage and Image Cropper, each flip button's picture shows the flip its label names. A mirror left to right is a vertical line with carets at its sides, and upside down is a horizontal line with carets above and below. The labels and actions don't change.
    - **Snapping while resizing (D74 points 1–6):** corner and edge drags snap to the same lines, within the same threshold, with the same guides, switch and Alt key as moving. Only the edges that move snap, the photo keeps its shape, the limits still win, and it works at multiples of 90° only. Typed values stay exact, and each drag is one undo step.
    - **Hint text:** the Canvas panel's note says that moving and resizing both snap, and that Alt drags freely.
  - **Verify:**
    - **User path:** `/tools/photo-collage` in `pnpm dev` with three photos:
      - drag a corner until one photo's right edge meets another's left edge, then the canvas edge: it snaps, the guide shows and the shape holds;
      - trim an edge to the canvas centre line;
      - with the switch off, or with Alt held, the same drags don't snap;
      - at 90° a resize snaps, and at 30° it doesn't;
      - each resize undoes in one step;
      - each flip button's picture matches its tooltip and flips the photo that way;
      - in `/tools/image-cropper`, the same for "Flip H" and "Flip V";
      - light and dark mode, 375 px.
    - **Tests:**
      - D74 in `geometry.test.ts` or `logic.test.ts`: every corner and side; the nearer edge wins; nothing beyond the threshold; the size limits and the photo's own edge; 90° and 30°; the shape kept; guides only for lines an edge really touches;
      - a component test that each flip button shows the right icon and flips the right way.
    - Eager JS unchanged; `pnpm check` green.

### Batch 3.12

**Batch 3.12 — OCR: read only the areas you draw on an image (D76, D36, D38)** *(owner request 2026-12-24; small; buildable now, independent of 3.11; built 2026-12-24, Builder's Calls D77–D79, checked in `pnpm dev` and in the production build, not committed)*
  - **Files:** `frontend/src/tools/image/ocr/` (the preview, the area maths in `logic.ts`, the run in `ocr.ts`, tests); `AGENTS.md` §1, this plan.
  - **Tasks:**
    - **Areas (D76 points 1, 2, 5):** draw up to 10 boxes on an image's preview, then move, resize and delete them by mouse, touch or keyboard. They are numbered in the order drawn, and Clear areas removes them all. With no box, the whole image is read as now.
    - **Reading (D76 points 2, 3):** each area is cut from the full-size image before the existing preparation and read in order. The result has one block per area, and Copy and Download join them with a blank line.
    - **PDFs (D76 point 4):** no area controls, and a short note says areas work on images.
  - **Verify:**
    - **User path:** `/tools/ocr` in `pnpm dev`:
      - a screenshot with text in several places: one area reads only that text, and two areas give two blocks in the order drawn;
      - move and resize a box, then read again without reopening the file;
      - a small area in a large photo reads better than the whole image did;
      - Clear areas, then Read: the whole image is read;
      - a PDF shows the note and reads as before;
      - draw, move, resize and delete by keyboard and by touch (DevTools device mode);
      - light and dark mode, 375 px.
    - **Tests:** the area maths (image pixels from preview pixels at different preview sizes, clamping to the image, the minimum size, the 10-area cap, renumbering after a delete) and the run (only the areas are read, in order, cut before preparation; no areas = the whole image), with empty and malformed input.
    - Eager JS unchanged; `pnpm check` green. No gateway run is needed (the `/ocr/` path and CSP don't change), but the area run must work in the production build (`pnpm --filter @rhea/frontend preview`).

---

## Phase 4: Backend API + aaPanel MySQL 8 (`backend/`)

### Batch 4.1

**Batch 4.1 — Fastify 5 starter, production Docker and the `/api/` gateway**

Spec: `docs/design/backend-and-database.md`. Integration steps: `docs/design/backend-and-database.md` §5. Prompt: `docs/prompts/START-PHASE-4.md` (removed in the 2026-12-17 restructure, D34; see git history).
- [x] Starter Fastify 5 `@rhea/backend` workspace package (`GET /api/v1/health`, `GET /api/v1/hello`, `trustProxy`, Zod env & query validation, RFC 9457 `application/problem+json` error/404 handler, ESLint monorepo boundaries, Vite `/api` dev proxy, Vitest suite, `esbuild` bundle).
- [x] Production Docker & Gateway wiring (`backend/Dockerfile`, `.dockerignore`, active `backend` + opt-in `--profile worker` in `deploy/docker-compose.yml`, same-origin `/api/` reverse proxy + `.mjs` gzip + CSP in `deploy/nginx.conf`, `.github/workflows/ci.yml`).

### Batch 4.2

**Batch 4.2 — Prisma 7 + `tools_db` and rate limiting**

- [x] Add Prisma 7 + `@prisma/adapter-mariadb` → aaPanel MySQL 8 `tools_db` (first table: `media_download_jobs`; `migrate` compose service).
- [x] Rate limiting (`@fastify/rate-limit`, Redis-backed; real client IP via nginx `CF-Connecting-IP`).

### Batch 4.3

**Batch 4.3 — Media Downloader (D22–D26)**

- [x] **Media Downloader backend** (`docs/design/media-downloader.md`): inspect/jobs/file/cancel API, yt-dlp worker, SSRF egress proxy, BullMQ + Redis, expiry/crash recovery, Docker `worker`/`migrate` targets.
- [x] Media Downloader frontend page (`media/media-downloader`, `server-async`): inspect, format picker, audio conversion, subtitles, job polling, save/cancel/delete.
- [x] Media Downloader verified end-to-end locally in Docker (then `docker-compose.local.yml`; now `docker-compose.dev.yml`, D32).

The server check (`docs/design/deployment.md` §8) and Cloudflare Access moved to Batch 4.5 in [`docs/plan.md`](../plan.md).

### Batch 4.4

**Batch 4.4 — URL Shortener: server-sync tool with public `/s/:code` redirects ([deployment.md](../design/deployment.md) §9, D33)** *(built 2026-12-02)*
  - [x] `url-shortener` · network — **built 2026-12-02** (D33; backend `backend/src/modules/url-shortener/`, nginx `location /s/`, `URL_SHORTENER_ENABLED`). Follow-ups: put `/api/v1/url-shortener/*` behind Cloudflare Access on the server before enabling; optional purge of long-expired rows. Original spec: `short_links` table (code, target, created/expiry, click count, owner token hash); create via API, redirect via a **server-side** route (e.g. `/s/:code` → new nginx `location` to the backend, 302, `Referrer-Policy`). Only `http(s)` targets, no self-referencing loops, optional expiry. Abuse risk: a public shortener on your domain attracts phishing/spam — keep creation behind Cloudflare Access, rate-limit, allow owner deletion.
  - Its follow-ups: Cloudflare Access is in Batch 4.5; the purge of long-expired rows is under "Later".

### Batch 4.4.5

**Batch 4.4.5 — PDF tools work through the production gateway: serve `.mjs` as JavaScript ([audit 2026-12-17](../audits/2026-12-17-batch-3.6.md) finding 1, [deployment.md](../design/deployment.md) §3, §6)** *(small; must land before Batch 4.5)*
  - **Files:** `deploy/nginx.conf`; `docs/design/deployment.md` §3 and §6; `deploy/deploy.sh` (its post-deploy checks) and `.github/workflows/ci.yml` (a gateway smoke step), both already changed in the tree by Batch P.5 Group A.
  - **Tasks:**
    - **The MIME type:** the gateway serves `.mjs` with a JavaScript `Content-Type`, and every other file type keeps the type it has today.
    - **Guards so it can't come back:** the `deployment.md` §6 list, the `deploy.sh` post-deploy checks and a CI step that runs the built gateway image each assert the `.mjs` `Content-Type`.
  - **Verify:**
    - **User path, through the gateway** (production image + `deploy/nginx.conf`): `/tools/pdf-to-image` shows page previews and `/tools/ocr` reads a PDF, with no module-script error in the console; before and after.
    - A `Content-Type` table for one file of every extension the gateway serves, before and after, identical except `.mjs`.
    - `pnpm check` green; `docker compose -f deploy/docker-compose.yml config --quiet` exit 0.

### Batch 4.4.6

**Batch 4.4.6 — Missing assets are never cached long: one `Cache-Control` per response ([audit 2026-12-17](../audits/2026-12-17-batch-3.6.md) finding 2, [deployment.md](../design/deployment.md) §3, §6)** *(small; land before Batch 4.5 so Cloudflare and browsers never see a year-long 404 from the first deploy on)*
  - **Files:** `deploy/nginx.conf` (`location /assets/` and `location /ocr/`); `docs/design/deployment.md` §3 and §6; `deploy/deploy.sh` (post-deploy checks) and `.github/workflows/ci.yml` (the gateway smoke step from Batch 4.4.5).
  - **Tasks:**
    - **Found files:** a 200 (and a 304) under `/assets/` and `/ocr/` carries exactly one `Cache-Control: public, max-age=31536000, immutable`.
    - **Missing files:** a 404 under `/assets/` and `/ocr/` carries an explicit `Cache-Control` that forbids caching it (for example `no-store`), not a year and not nothing.
    - **Nothing else changes:** the security headers and CSPs on both locations, the `.mjs` type (Batch 4.4.5), and every other location.
    - **Guards:** `deployment.md` §6 checks 7–8, `deploy.sh` and the CI gateway step assert both rules.
  - **Verify:**
    - `curl -I` table through the production gateway image, before and after: a real and a missing file under `/assets/` and `/ocr/<id>/`, a `304` (`If-None-Match` or `If-Modified-Since`), `/`, `/index.html`, `/sandbox/js-runner.html`; every `Cache-Control` line shown.
    - **User path:** the dashboard, one tool and `/tools/ocr` on an image still load through the gateway; the second load of a tool comes from cache (DevTools).
    - `pnpm check` green; `shellcheck`, `actionlint` clean; compose config exit 0.

### Batch 4.8

**Batch 4.8 — Short links open a preview page first: where it goes, what it is, and warnings, before the visitor continues ([batch-4.8-design.md](batch-4.8-design.md), [deployment.md](../design/deployment.md) §9, D27, D33, D41, D52)** *(owner request 2026-12-17; buildable now, live after Batch 4.5 like the rest of the shortener)*
  - **Files:** `backend/src/modules/url-shortener/` (routes, service, repository, page rendering, a preview module), `backend/src/infra/safe-fetch.ts` (final URL + chain, truncate mode), `backend/prisma/` (a new migration adding `previewCount`), `backend/src/config/env.ts` (`URL_SHORTENER_PREVIEW_FETCH`), `backend/package.json` (an HTML tokenizer), `shared/src/url-shortener.ts`, `frontend/src/tools/network/url-shortener/`, tests; `docs/design/deployment.md` §9, `docs/design/codebase-reference.md`, `docs/design/security-and-privacy.md`.
  - **Tasks:**
    - **Routes (design §2):** `/s/:code` is the preview page for every client; `/s/:code/go` continues with today's redirect headers; `/s/:code/image` is the proxied preview image; everything else under `/s/` stays 404; expiry and deletion apply to all three.
    - **Fetch (design §3):** only through `safe-fetch` (extended and tested); `<head>` metadata parsed with a tokenizer; sanitised values; visit-time fetch with a bounded ~1 h cache (~5 min for failures) and single-flight; the `URL_SHORTENER_PREVIEW_FETCH` kill switch.
    - **Warnings (design §4):** every row, including the hard stop when the destination now resolves to a non-public address (no Continue, and `/go` refuses).
    - **Page (design §5):** the shared page shell with the hashed CSP plus `img-src 'self'`; chat-unfurl tags from configuration, not the `Host` header; accessible in light and dark mode at 320 px.
    - **Counts (D52 point 5):** a `previewCount` column (additive migration, D41); previews and continues counted by their own routes; both shown in the tool.
  - **Verify:**
    - **User path:** in the dev compose stack, create a link in `/tools/url-shortener`, open `/s/<code>` in a browser: title, description and image of a real page; Continue reaches it; the tool shows Previews 1 / Continued 1. Also a link to a file download, to an `http:` site, to another shortener, and to a page that times out. Light and dark mode, 320 px, keyboard only.
    - **Front door:** `curl -si` through Vite on `5173` for `/s/<code>`, `/s/<code>/go`, `/s/<code>/image`, an expired and an unknown code; the `/s/` headers (CSP, no-referrer, no-store, robots).
    - **Tests:** design §7, all of it; the new migration applies on a fresh `tools_db` and on one with existing links.
    - `pnpm check` green; the frontend chunk for the tool still lazy; no new eager JS.
