Read `AGENTS.md` and `docs/agent/03-tool-development.md` before writing code. Use `apps/web/src/tools/json-formatter/` as your canonical reference.

Build the **Developer Utilities** category tools (all `executionMode: 'browser'`, `category: 'developer'`). Do NOT overwrite `json-formatter` or `base64-codec` (already built in Phase 1).

### Tools to Build (one isolated folder per slug under `apps/web/src/tools/`)
1. `data-format-converter` — **JSON / YAML / TOML / CSV Converter**: Bidirectional conversion with format selector, indent control, and clear parse error reporting (`js-yaml`, `smol-toml`, `papaparse`).
2. `json-to-schema` — **JSON to TypeScript & Zod Generator**: Paste JSON and generate TypeScript interfaces or Zod schemas with optional root type name and optional/nullable inference.
3. `jwt-decoder` — **JWT Decoder & Inspector**: Decode Base64URL header & payload, format `exp`/`iat`/`nbf` timestamps with expired badge, and verify HS256/HS384/HS512 signatures locally using Web Crypto (`crypto.subtle`).
4. `url-codec` — **URL Encoder / Decoder & Query Parser**: Encode/decode full URL or URI component, plus interactive table to inspect, edit, add, and rebuild query parameters (`new URL()`).
5. `html-entity-codec` — **HTML Entity Encoder / Decoder**: Escape/unescape named and numeric HTML entities cleanly.
6. `hash-generator` — **Hash & HMAC Generator**: Compute SHA-1, SHA-256, SHA-384, SHA-512 (Web Crypto) plus MD5/CRC32 for text or dropped files, with HMAC secret key mode and hex/Base64 output toggle.
7. `regex-tester` — **Regex Tester & Debugger**: Live match highlighting, capture groups table, flags (`g`, `i`, `m`, `s`, `u`), and replace preview. Run regex execution inside a **Web Worker with timeout cancellation** to prevent ReDoS/UI freezes.
8. `text-diff` — **Text & Code Diff Checker**: Side-by-side and unified inline diff with ignore-whitespace and ignore-case toggles (`diff`).
9. `sql-formatter` — **SQL Formatter**: Format queries with dialect selector (PostgreSQL, MySQL, SQLite, Standard SQL), keyword casing, and indent size (`sql-formatter`).
10. `xml-formatter` — **XML Formatter & Validator**: Pretty-print, minify, and validate XML with syntax error messages (`fast-xml-parser` or `DOMParser`).
11. `markdown-previewer` — **Markdown Live Previewer**: Split-pane GFM preview with live word count and sanitized HTML export (`marked` + `dompurify` — always sanitize rendered HTML).
12. `cron-generator` — **Cron Expression Generator & Parser**: Visual builder + text input translating 5-field cron strings to plain English and listing the next 10 run timestamps (`cronstrue`, `cron-parser`).
13. `env-formatter` — **`.env` Formatter & Sanitizer**: Sort keys alphabetically, highlight duplicate keys, validate syntax, and generate a safe `.env.example` with values stripped.
14. `string-escape` — **String Escape / Unescape**: Escape/unescape JSON strings, regex patterns, JS string literals, and SQL string literals.
15. `number-base-converter` — **Number Base Converter**: Live synchronized Binary, Octal, Decimal, and Hexadecimal inputs using `BigInt` (no 53-bit precision loss).
16. `docker-run-to-compose` — **Docker Run to Compose Converter**: Pure TypeScript parser converting `docker run` commands (`-p`, `-v`, `-e`, `--name`, `--restart`, `--network`, image, command) into formatted `docker-compose.yml` YAML.

### Strict Rules
- Every tool folder MUST contain `meta.ts` (lightweight metadata ONLY — zero heavy library imports), `logic.ts` (pure TypeScript), `logic.test.ts` (Vitest unit tests including edge cases), and `index.tsx` (lazy-loaded React UI using `@/components/tool-kit/` and `@/components/ui/`).
- NEVER edit router, sidebar, dashboard, or registry files manually — rely strictly on `import.meta.glob`.
- NEVER import from another tool folder (`src/tools/<other>/`).
- Install any new npm dependencies inside `apps/web` only, and import heavy libraries ONLY inside the specific tool's `logic.ts` or `index.tsx` so Vite splits them into async chunks.
- Work in batches of 4 tools, verifying `pnpm typecheck` and `pnpm test` after each batch.
- At the end, run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build`, and verify every new tool emitted its own lazy chunk in `apps/web/dist/assets/`.