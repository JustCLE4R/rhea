# 06 — Phased Roadmap, Starter Tool Specs & Backlog

## Phase 1: Platform Foundation (BUILD NOW)

### Core Deliverables
- [ ] Initialize a standard `pnpm` workspace monorepo (root `package.json` with `pnpm -r` scripts and repo-wide TypeScript/ESLint, root `eslint.config.js` + `tsconfig.base.json` + `scripts/`, `shared/` = `@utilix/shared`, `frontend/` = `@utilix/frontend`).
- [ ] Configure Vite + React 19 + TypeScript (strict) + Tailwind CSS v4 (`@tailwindcss/vite`) + shadcn/ui + `@/*` aliases.
- [ ] Configure ESLint flat config with strict cross-tool import boundary rules (`frontend/src/tools/**` cannot import sibling tool folders).
- [ ] Configure Vitest + React Testing Library + jsdom.
- [ ] Build App Shell: responsive collapsible sidebar + mobile drawer, top bar, FOUC-free dark mode toggle (`system` / `light` / `dark`), `Cmd+K` global fuzzy search (`cmdk`), Settings modal (Preferences JSON export/import + clear recents).
- [ ] Build Zustand persisted preferences store (`favorites`, `recentTools` max 8, `theme`, `sidebarCollapsed`).
- [ ] Build `import.meta.glob` auto-registry (`src/registry/`) + registry integrity test (`index.test.ts`).
- [ ] Build TanStack Router code-based tree (`/`, `/category/$category`, `/tools/$slug`, `NotFoundPage`) with `<ToolErrorBoundary>` and `<Suspense fallback={<ToolSkeleton />}>`.
- [ ] Build shared `src/components/tool-kit/` primitives (`ToolPageShell`, `ToolErrorBoundary`, `ToolSkeleton`, `CopyButton`, `SplitPane`, `CodeTextarea`, `FileDropzone`).
- [ ] Build `scripts/create-tool.mjs` (`pnpm create-tool <slug> --name "..." --category ...`).
- [ ] Build 3 starter tools (specifications below).
- [ ] Create Phase 1 deployment files (`frontend/Dockerfile`, `deploy/nginx.conf`, `deploy/docker-compose.yml`) and root `README.md`.

### Phase 1 Starter Tools (Proof of Architecture)
1. **`json-formatter`** (`category: 'developer'`, `executionMode: 'browser'`):
   - Format JSON with selectable indent (`2 spaces`, `4 spaces`, `Tab`), Minify mode, Sort Keys alphabetically toggle.
   - Validate JSON and display human-readable syntax error message (with line/column position extracted when available).
   - "Load Sample" button, Copy output, Download `.json` file.
   - Pure `logic.ts` + thorough `logic.test.ts` (valid objects, nested arrays, sort keys, minify, invalid JSON, empty input).
2. **`base64-codec`** (`category: 'developer'`, `executionMode: 'browser'`):
   - Encode & Decode text with full **UTF-8 / Unicode / emoji safety** (using `TextEncoder` / `TextDecoder`, NOT naive `btoa`/`atob` that crashes on non-Latin1 characters).
   - URL-safe Base64 toggle (`+` -> `-`, `/` -> `_`, optional padding strip).
   - Live Swap button (moves output into input and toggles encode/decode mode).
   - Graceful error feedback on malformed Base64 input.
   - Pure `logic.ts` + thorough `logic.test.ts` (ASCII, emoji/Unicode, URL-safe mode, invalid Base64, empty string).
3. **`password-generator`** (`category: 'generators'`, `executionMode: 'browser'`):
   - Cryptographically secure generation via `crypto.getRandomValues` (unbiased rejection sampling — no `Math.random()`).
   - Length slider (`8` to `128`), toggles for Uppercase, Lowercase, Numbers, Symbols, Exclude Ambiguous characters (`0O1lI`).
   - Bulk generate (`1` to `20` passwords), entropy/strength indicator badge, Regenerate button, per-row Copy and Copy All buttons.
   - Pure `logic.ts` + thorough `logic.test.ts` (length compliance, charset guarantees, ambiguous exclusion, bulk count, entropy calculation).

### Phase 1 Acceptance Checklist (ALL Must Pass Before Finishing)
1. `pnpm install` (at the repo root) exits 0 with zero workspace/peer errors.
2. `pnpm typecheck` exits 0 with zero TypeScript errors.
3. `pnpm lint` exits 0 and enforces cross-tool isolation rules.
4. `pnpm test` passes all starter tool tests + registry integrity test.
5. `pnpm build` exits 0 AND `frontend/dist/assets/` contains separate lazy JS chunks for `json-formatter`, `base64-codec`, and `password-generator` (confirming code splitting works).
6. Running `pnpm create-tool demo-test --name "Demo Test" --category developer` generates a valid folder cleanly (remove the temporary `demo-test` folder after verifying).

---

## Future Phases & Tool Backlog (Do NOT Build in Phase 1)

### Phase 2: Core Browser Developer & Productivity Tools
- **Developer:** JWT Decoder, URL Encoder/Decoder, UUID/ULID Generator, Hash Generator (Web Crypto SHA-256/512), Regex Tester, Text Diff Checker, SQL Formatter, Markdown Previewer, XML Formatter, Cron Expression Generator, JSON ↔ YAML ↔ CSV Converter.
- **Productivity:** Word/Character Counter, Text Cleaner, Case Converter, Duplicate Line Remover, List Sorter, Date Calculator, Timestamp Converter, Unit Converter, Percentage/Discount/Loan Calculators, Pomodoro Timer.

### Phase 3: Generators & Browser-Side Media / Light PDF
- **Generators:** QR Code Generator, Random Number/String Generator, Color Palette Generator, CSS Gradient/Shadow Generator, Aspect Ratio & WCAG Contrast Checker.
- **Image (Browser Canvas / `exifr`):** Image Resizer, Cropper, Compressor, Format Converter (PNG/JPG/WebP), Image to Base64, Favicon Generator, EXIF Metadata Viewer.
- **Light PDF (`pdf-lib` <25 MB):** Basic PDF Merger & Splitter in browser; add Web Worker offloading for heavy client loops.

### Phase 4: Backend API + aaPanel MySQL 8 (`backend`)
- Enable `--profile backend` (Fastify 5 + Prisma 7 + `@prisma/adapter-mariadb` -> aaPanel MySQL 8 `tools_db`).
- Implement chunked uploads (10–20 MB), magic-byte validation, RFC 9457 error handling, rate limiting, and `/api/` Nginx proxy.
- Ship fast sync tools: `sharp` batch image processing, `qpdf` medium PDF operations, HTTP Header / DNS / SSL Inspector.

### Phase 5: Heavy Processing & BullMQ Workers
- Enable `--profile worker` (`redis:7-alpine` + BullMQ worker container + `/data/tmp` shared volume + 15-min TTL cleanup).
- Implement SSE job progress streaming (`GET /api/v1/jobs/:id/events`) and Cloudflare Access auth protection.
- Ship heavy tools: PDF Compressor (`Ghostscript`), PDF to Image (`poppler`), Image to PDF, OCR (`Tesseract`), Video/Audio Converter (`FFmpeg`), Media Downloader (`yt-dlp`).

### Phase 6: AI & Advanced Scalability
- Proxied LLM / AI utilities, optional passkey/OAuth sync, optional hardware video transcode passthrough (`/dev/dri`).
