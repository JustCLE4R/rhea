# 06 — Roadmap, Acceptance Criteria & Tool Backlog

Keep the checkboxes current. When you finish an item, tick it here and update `AGENTS.md` §1.

---

## Phase 1: Platform Foundation ✅ (implemented)

### Core deliverables
- [x] Standard pnpm workspace monorepo: root `package.json` (`pnpm -r` scripts, TypeScript + ESLint
      devDeps), root `eslint.config.js` + `eslint-rules/`, `tsconfig.base.json`, `scripts/`;
      packages `shared/` (`@utilix/shared`) and `frontend/` (`@utilix/frontend`).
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
- [ ] **Build and run the Docker image** on a machine with Docker running and do `05` §6 checks.
- [ ] Add a Content-Security-Policy to `deploy/nginx.conf` (needs a hash for the inline theme script; draft policy in `13` §4).
- [ ] Commit the current working tree. Only an initial `feat:` commit exists; later restructures and docs are uncommitted.
- [ ] Add CI running `pnpm check` + the Docker build (proposal in `15` §4).
- [ ] Add a `RuleTester` suite for `eslint-rules/tool-boundaries.js` (`11` §8).
- [ ] Optional: consider `zod/mini` in the shell if the entry chunk size matters (currently ~103 KB gzip; budgets in `14` §2).

---

## Phase 2: Core browser developer & productivity tools (NEXT)

All `executionMode: 'browser'`. Build each with `pnpm create-tool <slug> --name "…" --category <cat>`
and follow `03-tool-development.md`. Suggested slugs:

### Developer (`--category developer`)
| Tool | Slug | Notes |
| --- | --- | --- |
| JWT Decoder | `jwt-decoder` | Decode header/payload (Base64URL), show `exp`/`iat` as dates; no signature verification claims |
| URL Encoder/Decoder | `url-codec` | `encodeURIComponent` vs `encodeURI`; query-string parser table |
| UUID/ULID Generator | `uuid-generator` | `crypto.randomUUID()`; v4 + v7; ULID; bulk + copy all |
| Hash Generator | `hash-generator` | Web Crypto SHA-1/256/384/512 (text + file via `FileDropzone`); hex/Base64 output |
| Regex Tester | `regex-tester` | Flags, match highlighting, groups table; guard catastrophic patterns (time limit / Worker) |
| Text Diff Checker | `text-diff` | Line/word diff; a small diff lib is OK inside the tool chunk |
| SQL Formatter | `sql-formatter` | `sql-formatter` npm package, imported only in the tool |
| Markdown Previewer | `markdown-preview` | Sanitize HTML output (e.g. DOMPurify) |
| XML Formatter | `xml-formatter` | `DOMParser` validation with error location |
| Cron Expression Helper | `cron-helper` | Human-readable description + next N run times |
| JSON ↔ YAML ↔ CSV | `data-converter` | `yaml` / `papaparse` inside the tool only |

### Productivity (`--category productivity`)
Word/Character Counter (`text-counter`), Text Cleaner (`text-cleaner`), Case Converter (`case-converter`),
Duplicate Line Remover (`dedupe-lines`), List Sorter (`list-sorter`), Date Calculator (`date-calculator`),
Timestamp Converter (`timestamp-converter`), Unit Converter (`unit-converter`),
Percentage/Discount/Loan Calculators (`percentage-calculator`, `loan-calculator`), Pomodoro Timer (`pomodoro-timer`).

**Platform work likely needed in Phase 2** (do as separate, tested tool-kit changes):
- A reusable options bar component (the `rounded-lg border bg-card px-4 py-3` pattern repeats).
- URL search params for tool options (`08-recipes.md` §8) for bookmarkable configurations.

---

## Phase 3: Generators & browser-side media / light PDF

- **Generators:** QR Code Generator, Random Number/String Generator, Color Palette Generator,
  CSS Gradient/Shadow Generator, Aspect Ratio & WCAG Contrast Checker.
- **Image (Canvas / `exifr`):** Resizer, Cropper, Compressor, Format Converter (PNG/JPG/WebP),
  Image to Base64, Favicon Generator, EXIF Viewer. Use `FileDropzone`.
- **Light PDF (`pdf-lib`, <25 MB):** merge & split in the browser; move heavy loops to a Web Worker.

---

## Phase 4: Backend API + aaPanel MySQL 8 (`backend/`)

Spec: `04-backend-and-database.md`. Integration steps: `04` §5. Prompt: `docs/prompts/START-PHASE-4.md`.
- Enable the `backend` compose profile (Fastify 5 + Prisma 7 + `@prisma/adapter-mariadb` → aaPanel MySQL 8 `tools_db`).
- Chunked uploads (10–20 MB), magic-byte validation, RFC 9457 errors, rate limiting, `/api/` proxy.
- Fast sync tools: `sharp` batch images, `qpdf`, HTTP header / DNS / SSL inspector.

## Phase 5: Heavy processing & BullMQ workers
- Enable the `worker` profile (`redis:7-alpine` + BullMQ worker + `/data/tmp` volume + 15-min TTL cleanup).
- SSE job progress (`GET /api/v1/jobs/:id/events`), Cloudflare Access protection.
- Tools: PDF compressor (Ghostscript), PDF → image (Poppler), image → PDF, OCR (Tesseract),
  video/audio converter (FFmpeg), media downloader (`yt-dlp`).

## Phase 6: AI & advanced
- Proxied LLM utilities, optional passkey/OAuth sync, optional hardware transcode passthrough (`/dev/dri`).
