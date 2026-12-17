# Performance Budgets & Dependency Policy

> **Related:** [frontend.md](frontend.md) · [recipes.md](recipes.md) · [security-and-privacy.md](security-and-privacy.md). Index: [README.md](README.md).

The platform's core promise: **the dashboard stays fast no matter how many tools exist.** This doc
sets the budgets, explains how to measure them, and sets rules for adding libraries. Bundle mechanics
are in `frontend.md` §7; the bundle gotcha is in `troubleshooting.md` §11.

---

## 1. Baseline (Phase 1 production build)

| Asset | Raw | Gzip | Loaded |
| --- | --- | --- | --- |
| `index-*.js` (shell + all `meta.ts` + shell deps: Radix shell parts, cmdk, sonner, zod, zustand, lucide icons used) | 341 KB | **102.7 KB** | Eagerly |
| `vendor-react-*.js` | 218 KB | **68.2 KB** | Eagerly (modulepreload) |
| `vendor-router-*.js` | 74 KB | **26.2 KB** | Eagerly (modulepreload) |
| `rolldown-runtime-*.js` | 0.8 KB | 0.4 KB | Eagerly |
| `index-*.css` | 67 KB | 11.8 KB | Eagerly |
| **Eager JS total** | | **≈ 197.5 KB** | |
| `json-formatter-*.js` | 30 KB | 10.5 KB | On first visit |
| `password-generator-*.js` | 18 KB | 6.9 KB | On first visit |
| `base64-codec-*.js` | 8.5 KB | 3.3 KB | On first visit |
| Shared lazy chunks (`switch-*.js`, `SplitPane-*.js`) | 4–9 KB | 2–3 KB | When a tool needs them |

Re-measure after platform changes and update this table.

**Re-measured 2026-12-02** (sum of gzip sizes of the JS files referenced by `dist/index.html`, Vite kB = 1,000 bytes):
commit `0551b27` (73 tools) **222.8 kB**; after the 14-tool batch (87 tools) **227.6 kB** — `index-*.js` 86.6 kB,
`vendor-react` 67.4 kB, shared `FavoriteButton-*.js` 32.2 kB, `vendor-router` 25.9 kB, `preload-helper-*.js` 9.8 kB.
The **220 kB budget was already exceeded before that batch**; growth per tool is ~0.3 kB (meta + icon), as planned.
Follow-up: investigate the eager shared chunks (`FavoriteButton-*.js`, `preload-helper-*.js`) or split tool metadata
so the dashboard budget holds at 100+ tools (planned as Batch P.1 in `docs/plan.md`).

**Re-measured 2026-12-17** at `f3b8588` (87 tools, same method, now scripted:
`node .claude/skills/rhea-batch/scripts/eager-size.mjs --budget 220`): **228.4 kB**, 7 files —
`index-*.js` 90.3 kB, `vendor-react` 67.4 kB, `FavoriteButton-*.js` 32.4 kB, `vendor-router` 25.9 kB,
`preload-helper-*.js` 9.8 kB, a small shared `dist-*.js` 1.8 kB, `rolldown-runtime` 0.6 kB. Since 2026-12-02 the
total grew 0.8 kB while `index-*.js` grew 3.7 kB, so the other eager chunks were reshuffled; no tools were added in between.

---

## 2. Budgets

| Budget | Limit | Why |
| --- | --- | --- |
| Eager JS (gzip, all chunks referenced by `index.html`) | **≤ 220 KB** | First load on mobile; growth must be deliberate |
| Growth of eager JS per change | **≤ +5 KB gzip** without justification in the change summary | Prevents slow creep |
| Per-tool `meta.ts` cost | ~0.3 KB (strings + one icon) | 100 tools × meta must stay small (~30 KB) |
| Tool chunk (gzip, excluding a justified heavy library) | **≤ 50 KB** | Fast first open of a tool |
| Heavy library (>100 KB gzip, e.g. PDF/WASM engines) | Must load **on demand inside the tool** (dynamic `import()` on first use), never at tool mount if avoidable | The tool opens instantly; cost is paid only when used |
| Main-thread work per keystroke | < ~16 ms for typical input | Smooth typing (`useDeferredValue` beyond that; Worker if >100 ms) |

---

## 3. How to measure

```bash
pnpm build                                   # Vite prints raw + gzip size per chunk
grep -o 'assets/[^"]*\.js' frontend/dist/index.html   # the eager set (entry + modulepreloads)
ls -la frontend/dist/assets | grep <slug>    # a tool's own chunk
grep -l "<distinctive identifier>" frontend/dist/assets/*.js   # where did library X end up?
```
After adding a library, confirm a distinctive symbol from it appears **only** in the tool's chunk
(or a lazy shared chunk), never in `index-*.js` or `vendor-*.js`.

---

## 4. Runtime performance patterns

- **Live transforms:** `useDeferredValue(input)` + `useMemo` (json-formatter). Avoid recomputing on unrelated renders.
- **Large inputs:** cap sizes with a clear message; prefer streaming or chunked processing for files;
  never hold multiple copies of big strings in state.
- **CPU-heavy work** (>~100 ms): move it to a Web Worker inside the tool folder (`recipes.md` §9). Keep
  `logic.ts` DOM-free so it can run there.
- **Lists:** render at most what's useful (e.g. 20 passwords). Virtualise only if a tool genuinely
  needs thousands of rows (add the library inside that tool).
- **Images/files:** use object URLs for previews and revoke them; use `createImageBitmap`/OffscreenCanvas where available.
- **Store selectors:** select slices (`usePreferences((s) => s.theme)`) so unrelated preference
  changes don't re-render.
- **Preloading:** the router preloads on hover intent for routes; tool chunks load on first visit.
  Don't add eager imports of tool code to "speed up" navigation.

---

## 5. Dependency policy

**Before adding a package, answer:**
1. Can it be done in <~30 lines with platform APIs (`Intl`, `TextEncoder`, `crypto.subtle`,
   `URL`, `DOMParser`, `structuredClone`)? Then don't add a package.
2. Who needs it? **One tool** → `pnpm --filter @rhea/frontend add <pkg>`, imported only inside
   that tool. **Shell** → justify the eager-bundle cost (§2). **Backend** → Phase 4 package.
3. Size (check bundlephobia/pkg-size or measure with §3), ESM support, tree-shakeability,
   maintenance activity, license (MIT/Apache/BSD/ISC preferred), install scripts.
4. Does it duplicate something we already have (zod, lucide, radix, sonner, cmdk)? Reuse instead.

**Rules**
- No new UI component library: use shadcn/ui + Radix (`recipes.md` §2).
- No moment.js/lodash-style mega-dependencies. Use `Intl` / native methods or small focused packages.
- No CSS-in-JS: Tailwind tokens only.
- `react-query` only in Phase 4+; no other state libraries.
- Record notable additions (new heavy library, new shell dependency) in `docs/decisions.md`.

---

## 6. Version policy & upgrades

- Ranges are caret (`^`) except **TypeScript `~6.0.3`** (blocked by typescript-eslint, D5).
- Upgrade in a dedicated change: `pnpm outdated`, `pnpm up -r <pkg>@<version>`, then `pnpm check`,
  the bundle checks (§3), and a manual smoke test (`pnpm dev`).
- Major upgrades (React, Vite, Tailwind, TanStack Router, Zod, ESLint) need the changelog read
  first. Update `frontend.md` §1, D19, and `troubleshooting.md` if new gotchas appear.
