# Utilix — Portable Agent Handoff & Session Memory

Use this file when handing off work on **Utilix (`tools.yudistira.dev`)** to another agentic AI (Claude Code, Codex CLI, Cursor, Gemini CLI, a new Antigravity conversation, or an external coding chat).

If your agent supports `.agents/` discovery natively, it will also load:
- **Persistent workspace memory:** [`.agents/rules/utilix-memory.md`](./rules/utilix-memory.md)
- **Task skills:**
  - [`.agents/skills/utilix-tool-builder/SKILL.md`](./skills/utilix-tool-builder/SKILL.md)
  - [`.agents/skills/utilix-backend-dev/SKILL.md`](./skills/utilix-backend-dev/SKILL.md)
  - [`.agents/skills/utilix-deploy-ops/SKILL.md`](./skills/utilix-deploy-ops/SKILL.md)

---

## Ready-to-Paste Kickoff Prompt for Another Agentic AI

Copy everything inside the box below when starting a new session on another AI or tool:

```text
You are continuing work on Utilix (`tools.yudistira.dev`), a pnpm monorepo (`shared`, `frontend`, `backend`) on Windows with Vite 8, React 19, TypeScript 6, Tailwind v4, shadcn/ui, Fastify 5, and Docker/Nginx deployment configs.

Before planning or editing any file:
1. Read `AGENTS.md` and `.agents/rules/utilix-memory.md`.
2. Open the relevant task doc from `AGENTS.md` §5 and the matching skill under `.agents/skills/`:
   - UI / browser tools: `.agents/skills/utilix-tool-builder/SKILL.md`
   - Backend API / shared contracts / Prisma Phase 4: `.agents/skills/utilix-backend-dev/SKILL.md`
   - Docker / Nginx / CSP / deployment: `.agents/skills/utilix-deploy-ops/SKILL.md`

Current verified state:
- Frontend has 72 browser tools grouped under `frontend/src/tools/<category>/<slug>/` (`developer` 18, `generators` 13, `image` 11, `network` 7, `pdf` 8, `productivity` 15; `media` and `ai` categories exist at 0 tools).
- Backend `@utilix/backend` has the minimal Fastify 5 starter (`GET /api/v1/hello`, `GET /api/v1/health`, RFC 9457 error handler, Zod env validation, Vitest tests, `esbuild` bundle, non-root `backend/Dockerfile`), proxied in dev via `/api` -> `127.0.0.1:3000`.
- Production Docker/Nginx/CSP (`tools.yudistira.dev`) and `.github/workflows/ci.yml` are ready to ship, pending live container verification on the Linux server (`docs/agent/05-deployment-and-infra.md` §6).

Strict constraints:
- Never violate tool isolation (one folder per tool under `frontend/src/tools/<category>/<slug>/`, lightweight `meta.ts`, pure `logic.ts`, zero cross-tool imports, auto-registered by `import.meta.glob`).
- Never delete unused SVG icons in `frontend/public/` (kept intentionally by user request).
- On Windows PowerShell, invoke `pnpm.cmd`; run `pnpm.cmd install/add` outside sandbox and `pnpm.cmd check` from the repo root before claiming any task is done. Do not commit, push, or deploy unless asked.
```

---

## Chronological Session Digest (What Was Built & Fixed)

| Milestone | Key Files / Outcomes |
| --- | --- |
| **1. Developer Tools Completed + CodeMirror 6 `CodeEditor`** | Finished all **18 `developer`** tools (fixed `cron-generator` wildcard `*` replace + valid character filtering; upgraded structured-data/code tools to lazy `@/components/tool-kit/CodeEditor` with OKLCH light/dark `--syntax-*` tokens). |
| **2. App Shell, Brand & Search UX** | Added `Local` / `Server` `executionMode` filter pills with URL state (`?mode=local\|server`) on `DashboardPage`; created candidate icons in `frontend/public/` and switched `BrandLogo` / `favicon.svg` to **Modular Nexus** (keeping extra `icon-*.svg` files intact); added `Footer`; fixed `CommandSearch` (`Ctrl+K`) scroll reset after clearing query (`useLayoutEffect` + `requestAnimationFrame`). |
| **3. Generators & Security (13 tools)** | Built 12 new browser tools using Web Crypto / rejection sampling + injectable `RandomSource`, interactive TOTP/barcode/QR/keypair/color/WCAG utilities (`password-generator` preserved). |
| **4. Image Tools (11 tools) & Category Folders (D20)** | Built 11 local Canvas/Web API image tools (`exif-viewer-stripper`, `svg-optimizer`, `favicon-generator`, etc.), then reorganized all `frontend/src/tools/` into `<category>/<slug>/` folders and updated `registry/index.ts`, `index.test.ts`, `eslint-rules/tool-boundaries.js`, and `scripts/create-tool.mjs`. |
| **5. Network & Sysadmin (7 tools) + Complete HTTP/MIME Data** | Built 7 network/sysadmin tools (`cidr-subnet-calculator`, `ipv6-converter`, `chmod-calculator`, `http-mime-reference`, `x509-cert-parser`, `user-agent-parser`, `bandwidth-calculator`). Fixed `http-mime-reference` search-icon overlap (flex wrapper) and card footer alignment (`<Separator />`), and expanded data into external JSON files: **96 HTTP codes** (`http-status-codes.json`) + **2,754** IANA official/de-facto media types (`mime-types.json`, lazy-loaded). |
| **6. Lightweight Browser PDF Tools (8 tools) + Live Previews** | Built 8 100% browser-only PDF tools using lazy-loaded `pdf-lib`, `jszip`, and local Vite worker `pdfjs-dist` (`pdf.worker.min.mjs`, zero CDNs), plus shared `@/lib/pdf-thumbnails.ts` so organizers, splitters, watermarkers, converters, and invoice generators render live visual previews. |
| **7. Productivity, Text & Math (15 tools) + Layout Fix** | Built 15 dependency-free productivity tools (`find-and-replace` ReDoS-safe Web Worker, `date-calculator` UTC clamped month arithmetic, `local-scratchpad` `CodeEditor`, etc.). Fixed `discount-tax-calculator` squished columns with `<SplitPane className="items-start">`, full-width stacked `Select`s, and `@source "./**/*.{ts,tsx}";` in `frontend/src/index.css`. |
| **8. Backend Foundation, Docker/Nginx/CI & Domain Rename** | Bootstrapped `@utilix/backend` (`Fastify 5`, `@utilix/shared` schemas, Zod env, RFC 9457 errors, Vite `/api` proxy, `esbuild` bundle, Vitest tests); added multi-stage non-root `backend/Dockerfile`, active `/api/` Nginx proxy + `.mjs`/`.wasm` gzip + hashed `Content-Security-Policy`, default + `--profile worker` Compose services, `.github/workflows/ci.yml`, and renamed all `mydomain.dev` references to **`tools.yudistira.dev`** (including regenerating the `x509-cert-parser` sample PEM + fingerprint). |

---

## Repo Health Check Baseline
Before handing off or resuming, run from repo root (`c:\Project\utilix`):
```powershell
pnpm.cmd check
```
All 4 phases of `pnpm check` (`typecheck` across `shared`/`backend`/`frontend`, `eslint . --max-warnings 0`, `vitest run` in `backend` + `frontend`, and production `build` in `backend` + `frontend`) were passing cleanly at handoff.
