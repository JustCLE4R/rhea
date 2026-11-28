Read `AGENTS.md` and `docs/agent/03-tool-development.md` before writing code. Use `apps/web/src/tools/json-formatter/` as your canonical reference.

Build the **Productivity, Text & Math Utilities** category tools (all `executionMode: 'browser'`, `category: 'productivity'`, zero heavy third-party dependencies needed).

### Tools to Build (one isolated folder per slug under `apps/web/src/tools/`)
1. `word-counter` — **Word, Character & Reading Time Counter**: Real-time counts for words, characters (with/without spaces), UTF-8 bytes, sentences, paragraphs, lines, reading time (~200 wpm), speaking time (~130 wpm), and top keyword frequency.
2. `text-cleaner` — **Text Cleaner**: Toggleable pipeline to trim lines, collapse extra spaces, remove blank lines, strip HTML tags, remove accents/diacritics, and strip non-ASCII characters.
3. `case-converter` — **Case Converter**: Instant conversion to `camelCase`, `PascalCase`, `snake_case`, `kebab-case`, `CONSTANT_CASE`, `Title Case`, `Sentence case`, `UPPERCASE`, and `lowercase` with one-click copy per result.
4. `duplicate-line-remover` — **Duplicate Line Remover & Frequency Counter**: Deduplicate lines with case-sensitive, trim-before-compare, and keep-order toggles, plus a frequency table showing removed duplicate counts.
5. `list-sorter` — **List Sorter & Manipulator**: Sort A–Z, Z–A, natural numeric, by line length, reverse, or Fisher-Yates shuffle; optionally add prefix/suffix or wrap each line in quotes.
6. `find-and-replace` — **Bulk Find & Replace**: Multi-line plain text or regex find-and-replace with match count preview, case-sensitivity toggle, and capture-group replacement support.
7. `markdown-table-generator` — **Markdown Table Generator**: Interactive grid editor (add/remove rows & columns, column alignment left/center/right, paste CSV/TSV to import) outputting formatted Markdown, HTML `<table>`, or CSV.
8. `timestamp-converter` — **Timestamp & Timezone Converter**: Live current Unix epoch clock + bidirectional conversion between Unix seconds/milliseconds, ISO-8601, and human-readable dates across selectable IANA timezones (`Intl.DateTimeFormat`).
9. `date-calculator` — **Date & Duration Calculator**: Calculate exact difference (years, months, days, total days, business/weekdays excluding Sat/Sun) between two dates, add/subtract intervals from a date, and compute exact age.
10. `unit-converter` — **Unit Converter**: Multi-category live converter for Length, Weight/Mass, Temperature, Data Storage (SI KB/MB/GB and IEC KiB/MiB/GiB), Speed, Area, and Time.
11. `percentage-calculator` — **Percentage Calculator**: Four interactive modes — "What is X% of Y?", "X is what % of Y?", "Percentage increase/decrease from X to Y", and "Reverse percentage (original value before X% change)".
12. `discount-tax-calculator` — **Discount & Tax Calculator**: Compute final price, total savings, and tax breakdown supporting stacked percentage/fixed discounts and tax-inclusive vs. tax-exclusive pricing.
13. `loan-calculator` — **Loan / Mortgage & Compound Interest Calculator**: Mode 1: loan monthly payment, total interest, and expandable amortization schedule table. Mode 2: compound interest calculator with recurring monthly contributions.
14. `pomodoro-timer` — **Pomodoro Timer & Focus Stopwatch**: Customizable work/short-break/long-break intervals, session counter, browser tab title live countdown, and synthesized completion chime via Web Audio API (no external audio files).
15. `local-scratchpad` — **Local Scratchpad**: Clean offline Markdown/plain-text notepad with multiple tabs persisted to its own namespaced `localStorage` key (`tools:scratchpad:v1`), auto-save status, and `.md`/`.txt` export.

### Strict Rules
- Every tool folder MUST contain `meta.ts` (lightweight metadata ONLY), `logic.ts` (pure TypeScript), `logic.test.ts` (Vitest tests covering boundary conditions like leap years, floating-point rounding, Unicode text, empty inputs), and `index.tsx` (lazy-loaded React UI).
- NEVER edit router, sidebar, dashboard, or registry files manually.
- NEVER import from another tool folder.
- Keep `local-scratchpad`'s persistence strictly inside its own tool folder (do NOT pollute the global Zustand `preferences` store).
- Work in batches of 4–5 tools, running `pnpm typecheck` and `pnpm test` after each batch.
- At the end, run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` and confirm separate lazy chunks in `apps/web/dist/assets/`.