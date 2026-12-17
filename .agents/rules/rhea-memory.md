# Rhea Session Memory (`tools.yudistira.dev`)

The owner's standing preferences and the environment gotchas that prior sessions paid for, so a new agent doesn't re-discover them. Everything else has one home (D34):

| You need… | It lives in |
| --- | --- |
| The current state (what runs, tool counts, budgets) | [`AGENTS.md`](../../AGENTS.md) §1 |
| Golden rules, repo map, commands, task router | [`AGENTS.md`](../../AGENTS.md) §2–§7 |
| What to build next, and the backlog | [`docs/plan.md`](../../docs/plan.md) |
| Why something is the way it is | [`docs/decisions.md`](../../docs/decisions.md) |
| Specs and references | [`docs/design/README.md`](../../docs/design/README.md) |
| Problems and their fixes | [`docs/design/troubleshooting.md`](../../docs/design/troubleshooting.md) |
| Step-by-step workflows | `.agents/skills/` (process: `rhea-batch`, `rhea-plan`, `rhea-audit`; domain: `rhea-tool-builder`, `rhea-backend-dev`, `rhea-deploy-ops`) |

**Don't put state here.** A count or a "done" written here goes stale (the old handoff file still said 72 tools at 87). Update `AGENTS.md` §1 instead.

---

## 1. Explicit Owner Preferences & Guardrails
- **Domain & Brand:** Product name is `Rhea` (`frontend/src/lib/site.ts` → `SITE_NAME`). Production domain/subdomain is reserved at **`tools.yudistira.dev`** (`yudistira.dev`). Never revert to `mydomain.dev`, and never create `backend.tools.yudistira.dev` (Cloudflare Free Universal SSL only covers one level: `*.yudistira.dev`).
- **Keep extra logo assets in `frontend/public/`:** The user chose the Modular Nexus icon (`favicon.svg`, formerly `icon-7-modular-nexus.svg`) and explicitly asked to keep the remaining `icon-*.svg` variants and `favicon.svgBAK` intact for future purposes — **never delete them as cleanup**.
- **Large reference datasets belong in `.json` files, not `logic.ts`:** E.g., `http-mime-reference` stores all **96 HTTP status codes** in `http-status-codes.json` and all **2,754** IANA official (2,392) + de-facto server (362) media types in `mime-types.json` loaded dynamically via `import('./mime-types.json')`.
- **Visual live previews on PDF tools:** Document-editing PDF tools (`pdf-page-organizer`, `pdf-splitter`, `pdf-watermark-numbers`, `pdf-merger`, `pdf-to-image`, `image-to-pdf`, `pdf-metadata-editor`, `invoice-pdf-generator`) MUST show real live previews via `@/lib/pdf-thumbnails` (locally bundled `pdfjs-dist` + `pdf.worker.min.mjs`, zero CDN URLs) or live sheet previews.
- **Syntax-highlighted code UI:** Always use lazy `@/components/tool-kit/CodeEditor` for structured data/code/markup (`json`, `sql`, `xml`, `html`, `yaml`, `toml`, `csv`, `typescript`, `javascript`, `markdown`, `env`, `css`); keep `CodeTextarea` only for plain prose/text.
- **No unsolicited git actions or DB/network boundary breaks:** Never commit/push/deploy unless asked; never touch the host `minecraft` MySQL database (`tools_db` / `tools_user` only); never bind containers on `0.0.0.0`.
- **The backlog is a to-do list, not a queue:** the remaining tools from the 2026-12-01 request (`docs/plan.md` "Later") are kept at the owner's request; build one only when the owner asks.
- **Roles (D34):** Claude Code plans, audits and writes the docs; the building agent writes code. Code from Claude Code only when the owner asks for it in that task.

---

## 2. UI & Engineering Gotchas Solved in Prior Sessions
- **Search inputs with leading icons:** Use a flex container (`flex h-9 items-center gap-2 ... focus-within:ring-[3px] ...`, matching `CommandInput` / `http-mime-reference`) — never `absolute` left icons that collide with placeholder/text.
- **Aligned card footers:** Use `<Separator />` inside `mt-auto flex flex-col gap-3` instead of ad-hoc `border-t pt-*` margins.
- **Calculator split-pane layouts:** Wrap multi-column calculators (`discount-tax-calculator`) in `<SplitPane className="items-start">` and stack `<Label>` above full-width `<SelectTrigger className="w-full">` instead of squeezing inline horizontal select rows inside form columns.
- **Command palette scroll reset:** `CommandSearch` uses `useLayoutEffect` + `requestAnimationFrame` resetting `listRef.current.scrollTop = 0` when `query` or `open` changes because `cmdk` mutates DOM order and calls `scrollIntoView`.
- **Wildcard field editing (`cron-generator`):** `sanitizeCronFieldInput` replaces `'*'` on keystroke instead of appending (`*5`), while preserving `'*/'` for step intervals (`*/15`).
- **Dates & leap-year clamping (`date-calculator`):** Use clamped month-anchor arithmetic in pure UTC so end-of-month spans like `2024-01-31` → `2025-03-02` never produce negative days.
- **Code & lint strictness:** ESLint runs `react-hooks` Compiler rules (`set-state-in-effect` is an error — derive with `useMemo` or update in event handlers, init dates lazily via `useState(() => ...)`), `@typescript-eslint/strict` (no `!` non-null assertions in `*.test.ts`, no inferrable type annotations on literals), `erasableSyntaxOnly` (no TS `enum` or parameter properties).
- **Sandboxed code and requests (D28–D31):** code execution and cross-origin requests go through `/sandbox/js-runner` and `/sandbox/http-client` pages (own CSP, `sandbox="allow-scripts"`) via `useSandboxFrame` / `useJsRunner`; shared DDL parser `@/lib/sql-ddl`.
- **Backend gotchas:**
  - Prisma client is generated into git-ignored `backend/src/generated/` (`typecheck`/`build` run `prisma generate`). `prisma migrate diff --from-migrations` needs a shadow DB; diff against the previous schema file instead (`backend/README.md`). `prisma`'s npm `latest` tag is an 8.0 RC — stay on `^7`.
  - BullMQ 6 accepts a raw ioredis instance; Worker/QueueEvents connections need `maxRetriesPerRequest: null`, API producers use fail-fast connections (`infra/redis.ts`).
  - `@rhea/shared` exports raw TS source (`./src/index.ts`), so `backend/scripts/build.mjs` bundles `@rhea/shared` inline with `esbuild` while marking npm dependencies external.
- **Windows / pnpm 12 / Tailwind v4 / Docker environment:**
  - Invoke `pnpm.cmd` in Windows PowerShell; run `pnpm.cmd install` / `pnpm.cmd add` outside sandbox; keep `allowBuilds: { esbuild: false }` in `pnpm-workspace.yaml` (never blanket-approve optional scripts).
  - Gotcha: in this Windows Git Bash, heredocs and `node -e` strings collapse backslashes — edit regexes/escapes with the Edit tool, not shell scripts.
  - Git Bash gotcha: from a lowercase `/c/...` cwd buildx bake fails with `--allow=fs.read=...`; use `(cd "$(pwd -W)" && docker compose ...)` (`docs/design/troubleshooting.md` #24b).
  - `@source "./**/*.{ts,tsx}";` in `frontend/src/index.css` ensures Tailwind v4 scans newly added `<category>/<slug>/` folders during `pnpm dev`.
  - Modifying the inline theme script in `frontend/index.html` invalidates `deploy/nginx.conf`'s CSP `'sha256-...'` hash — recompute with LF line endings and update every `add_header Content-Security-Policy` line in `deploy/nginx.conf`.
  - Validate Compose on Windows via `"C:\Program Files\Docker\Docker\resources\cli-plugins\docker-compose.exe" -f deploy/docker-compose.yml config --quiet` if `docker compose` CLI shim isn't wired; runtime container checks (`docs/design/deployment.md` §6) are still pending on the Linux VPS (Batch 4.5).
