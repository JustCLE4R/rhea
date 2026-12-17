---
name: rhea-tool-builder
description: >-
  Scaffold, implement, test, and verify isolated frontend mini-tools in Rhea
  (tools.yudistira.dev). Use when adding a new tool, updating an existing tool
  UI/logic, adding static reference datasets, or debugging bundle/ESLint/layout
  issues inside frontend/src/tools/.
---

> Claude Code mirror of `.agents/skills/rhea-tool-builder/SKILL.md` (shared with Cursor/Codex/Gemini/Antigravity). When you change one, apply the same change to the other.

# Rhea Tool Builder

> **Part of a batch from `docs/plan.md`?** The `rhea-batch` skill is the workflow (orient, ask once, prove the user path, verify, record, report); this skill is the how-to for its area.

Procedural workflow distilled from building the isolated tools in `frontend/src/tools/` (87 today across seven categories; current counts in `AGENTS.md` §1).

## Before Editing

1. Read `AGENTS.md`, `docs/design/tools.md`, `docs/design/ui-ux-and-accessibility.md`, and `docs/design/performance-and-dependencies.md`.
2. Inspect the closest canonical reference tool without ever importing from it:
   - Live text / code transform: `frontend/src/tools/developer/json-formatter/`
   - Mode tabs + `OptionsBar`: `frontend/src/tools/developer/base64-codec/`
   - Generator + rejection sampling + injectable `RandomSource`: `frontend/src/tools/generators/password-generator/`
   - ReDoS-safe Web Worker regex: `frontend/src/tools/developer/regex-tester/` or `frontend/src/tools/productivity/find-and-replace/`
   - Lazy JSON dataset (`96` HTTP + `2,754` MIME): `frontend/src/tools/network/http-mime-reference/`
   - PDF live thumbnails + dynamic `pdf-lib`: `frontend/src/tools/pdf/pdf-page-organizer/`

## Step-by-Step Procedure

1. **Scaffold inside the category folder** (Decision D20 — never place tools flat under `frontend/src/tools/`):
   ```powershell
   pnpm.cmd create-tool <slug> --name "<Name>" --category <category> --description "<Summary>"
   ```
   Work in batches of 3–4 tools when building a category, running focused checks between batches.
2. **Keep `meta.ts` minimal**: import only `lazy` from `'react'`, one icon from `'lucide-react'`, and `type { ToolDefinition }` from `'@/registry/types'`. Never import `./logic` or heavy packages here. Public URLs resolve to `/tools/<slug>`.
3. **Keep `logic.ts` pure and prototype-safe**:
   - No React/DOM UI imports (enforced by `eslint-rules/tool-boundaries.js`).
   - Return structured `{ output, error }` or typed results; never throw on empty or malformed user input.
   - Use `Object.fromEntries` / `Object.create(null)` / `Map` for user-supplied keys.
   - Use `crypto.getRandomValues` / `crypto.subtle` with rejection sampling (`Uint32Array<ArrayBuffer>`) for randomness/crypto — never `Math.random()`.
   - When handling large static catalogs (100+ items), extract data to `*.json` beside `logic.ts` and `await import('./data.json')` on demand when bulky (>50 KB).
   - When adding a tool-specific npm dependency on Windows, run `pnpm.cmd --filter @rhea/frontend add <pkg>` outside the sandbox (Bash/PowerShell `dangerouslyDisableSandbox: true`). Never run blanket `pnpm approve`.
4. **Build accessible, layout-clean UI in `index.tsx`**:
   - Wrap with `ToolPageShell` (`onReset` must restore all inputs & options).
   - Use lazy `@/components/tool-kit/CodeEditor` for JSON, SQL, XML, HTML, YAML, TOML, CSV, TS, JS, Markdown, `.env`, or CSS; keep `CodeTextarea` strictly for plain text.
   - Derive outputs with `useMemo` (+ `useDeferredValue` for heavy live inputs) or update inside event handlers — never call `setState` in `useEffect` (blocked by `react-hooks/set-state-in-effect`), and initialize dynamic dates lazily via `useState(() => ...)`.
   - For calculators with multiple fields/selects, use `<SplitPane className="items-start">` and stack `<Label>` above full-width `<SelectTrigger className="w-full">` so narrow/desktop cards never squish.
   - For search inputs with a leading icon, wrap the `<Search />` icon, bare `<input>`, and optional clear button inside a flex container (`flex h-9 items-center gap-2 ... focus-within:ring-[3px] ...`) rather than positioning the icon `absolute`.
   - For card footers, use `<Separator />` inside `mt-auto flex flex-col gap-3`.
   - For visual PDF/media tools: load `pdf-lib` / `jszip` via `await import(...)` inside async handlers (`D21`), render live previews with `@/lib/pdf-thumbnails` (locally bundled `pdf.worker.min.mjs`, zero CDNs), and revoke every `URL.createObjectURL` via `useRef<Set<string>>` + `revokePreviewUrls`.
5. **Avoid common TypeScript / ESLint failures**:
   - No `!` non-null assertions (even in `*.test.ts`); narrow explicitly with `if (!val) throw new Error(...)`.
   - No inferrable explicit type annotations on primitives (`const n: number = 0`).
   - Do not modify unrelated files (`router.tsx`, `SidebarNav.tsx`, `registry/index.ts`, extra icons in `frontend/public/`).
6. **Tick `docs/plan.md`** if completing a backlog item.

## Validation

Run from repo root after edits:
```powershell
pnpm.cmd check
Get-ChildItem frontend/dist/assets -Filter "<slug>-*.js"
```
Confirm:
- `pnpm.cmd check` exits `0` with zero ESLint warnings.
- `frontend/dist/assets/<slug>-*.js` exists (tool split into its own lazy chunk).
- Eager JS in `frontend/dist/index.html` stays `<= 220 KB` gzip and no `@codemirror/*`, `pdf-lib`, or `pdfjs-dist` module is in eager chunks (`docs/design/performance-and-dependencies.md`).
