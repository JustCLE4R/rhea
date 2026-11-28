Read `AGENTS.md` and `docs/agent/03-tool-development.md` before writing code. Reuse `@/components/tool-kit/FileDropzone`.

Build the **Lightweight Browser-Only PDF Tools** category (all `executionMode: 'browser'`, `category: 'pdf'`). Every tool runs 100% locally in the browser using `pdf-lib` (and `pdfjs-dist` strictly inside `pdf-to-image` for rendering) so sensitive PDFs never leave the user's device. Display a subtle inline advisory note on file tools recommending files under ~25–50 MB for smooth browser performance.

### Tools to Build (one isolated folder per slug under `apps/web/src/tools/`)
1. `pdf-merger` — **PDF Merger**: Upload multiple PDF files, show page counts per file, reorder files (move up/down buttons + drag reorder) or remove files, and merge into a single downloadable PDF (`pdf-lib`).
2. `pdf-splitter` — **PDF Splitter & Page Extractor**: Upload a PDF, view total page count, and either (a) extract a custom page range expression (e.g., `1-3, 5, 8-10` — build and unit-test a strict range parser in `logic.ts`) into one PDF, or (b) split every page / fixed chunk size into a downloadable `.zip` (`pdf-lib` + `jszip`).
3. `pdf-page-organizer` — **PDF Page Rotator & Deleter**: Upload a PDF, list all pages with per-page rotate (`90°` / `180°` / `270°`), move up/down, and delete toggles, then export the modified PDF (`pdf-lib`).
4. `image-to-pdf` — **Image to PDF Converter**: Upload multiple PNG/JPG images, reorder them, choose page size (`A4`, `Letter`, or `Fit to Image`), orientation (`Portrait` / `Landscape`), and margin size, then generate and download a multi-page PDF (`pdf-lib`).
5. `pdf-to-image` — **PDF to Image Converter**: Upload a PDF, select page range, output format (`PNG` / `JPEG`), quality, and render scale (`1x`, `1.5x`, `2x`), render pages onto Canvas using `pdfjs-dist` (configure the Vite worker cleanly via `new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)` so it bundles with zero external CDN dependencies!), preview thumbnails, and download individual images or all as `.zip` (`jszip`).
6. `pdf-watermark-numbers` — **PDF Watermark & Page Numbers**: Stamp either a diagonal/centered text watermark (custom text, opacity, font size, angle, color) and/or page numbers (position: bottom-center/bottom-right/top-right, format: `Page 1 of N` or `1 / N`) onto every page (`pdf-lib`).
7. `pdf-metadata-editor` — **PDF Metadata Viewer & Editor**: Inspect and edit `Title`, `Author`, `Subject`, `Keywords`, `Creator`, and `Producer` fields, plus a one-click **"Strip All Metadata"** button and clean PDF download (`pdf-lib`).
8. `invoice-pdf-generator` — **Simple Invoice / Receipt PDF Generator**: Clean form (sender info, client info, invoice number, issue/due dates, dynamic line items with qty/unit price, tax %, discount, currency selector, notes) that calculates totals live in `logic.ts` and generates a crisp, well-aligned downloadable PDF (`pdf-lib`).

### Strict Rules
- **CRITICAL BUNDLE RULE:** NEVER import `pdf-lib`, `pdfjs-dist`, or `jszip` inside `meta.ts` or any shared layout file. Import them strictly inside each tool's `logic.ts` or `index.tsx` so Vite isolates them into lazy chunks that NEVER load on the dashboard.
- Every tool folder MUST contain `meta.ts`, `logic.ts` (pure TS + testable helpers like page-range parsing, invoice totals, and `pdf-lib` byte transforms), `logic.test.ts` (Vitest tests creating real synthetic PDFs with `pdf-lib` to verify merge/split/rotate/watermark/metadata end-to-end!), and `index.tsx`.
- Handle encrypted/corrupted PDFs gracefully with a clear user-friendly error message (never crash the page).
- NEVER edit router, sidebar, dashboard, or registry files manually, and never import across tool folders.
- Work in batches of 3 tools, running `pnpm typecheck` and `pnpm test` after each batch.
- At the end, run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` and verify that the main entry bundle size did NOT grow with `pdf-lib` or `pdfjs-dist`.