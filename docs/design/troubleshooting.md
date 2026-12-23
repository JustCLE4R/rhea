# Troubleshooting & Known Gotchas

> **Related:** [recipes.md](recipes.md) · [deployment.md](deployment.md) · [testing.md](testing.md). Index: [README.md](README.md).

Every entry was hit while building this repo. Format: **symptom → cause → fix.** If you solve a new
non-obvious problem, add it here.

---

## Toolchain & editor

### 1. `pnpm: command not found`
pnpm isn't installed globally. Run `corepack enable` (Node ≤ 24 ships corepack) or `npm i -g pnpm`.
The version is pinned by `packageManager` in the root `package.json`.

### 2. Editor shows `Cannot find type definition file for 'vite/client'` (or other phantom TS errors) while `pnpm typecheck` passes
The VS Code TS server cached a state from when `node_modules` was missing or moved, or it's using
its bundled TypeScript instead of the workspace one. Fix: `pnpm install`, then the command palette →
**"TypeScript: Restart TS Server"**. `.vscode/settings.json` pins `typescript.tsdk` to
`node_modules/typescript/lib`; accept "Use Workspace Version" if prompted.

### 3. Peer warning from typescript-eslint, or lint crashes after a TypeScript upgrade
typescript-eslint 8.x supports TypeScript `>=4.8.4 <6.1`. TypeScript is pinned `~6.0.3` at the root.
**Don't upgrade to 7.x** until typescript-eslint supports it (then record the change in `docs/decisions.md`).

### 4. TS error about `baseUrl` being deprecated
TypeScript 6 deprecates `baseUrl`. Use `paths` alone (`"@/*": ["./src/*"]`), as in `frontend/tsconfig*.json`.

### 5. pnpm prints `Packages awaiting approval: @tanstack/react-router skills`
A pnpm 12 notice about optional package "skills". Harmless; installs, `--frozen-lockfile`, and
builds all succeed. Don't run `pnpm approve` unless the user asks.

### 6. `npm` / `yarn` lockfile appeared, or packages resolve strangely
Someone installed with the wrong tool or inside a package folder with a separate lockfile. Delete
the stray lockfile and `node_modules`, then run `pnpm install` at the root. There is exactly one
lockfile: `pnpm-lock.yaml` at the root.

---

## Lint

### 7. `react-hooks/set-state-in-effect` (or other React Compiler rules) fail lint
`eslint-plugin-react-hooks` 7 enables React Compiler rules as errors. Don't derive state with
`useEffect(() => setX(f(y)), [y])`. Use `const x = useMemo(() => f(y), [y])`, or update state in
the event handler that changes the input (pattern: `password-generator/index.tsx` → `update()`).

### 8. `react-hooks/exhaustive-deps` is an **error**, not a warning
Configured deliberately in `eslint.config.js`. Include every dependency; stabilise callbacks
instead of suppressing the rule.

### 9. `local/tool-boundaries` fires unexpectedly, or not at all
- It only applies to files under the `srcDir` passed in `eslint.config.js` (`frontend/src`). If you
  move the frontend, update `FRONTEND_SRC` there.
- Relative imports are resolved with `path.posix.join` + normalize, and Windows drive letters are
  lower-cased (`C:` vs `c:` differs between CLI and editor). Don't switch to `path.posix.resolve`:
  it treats `C:/…` as relative and flags every `./logic` import.
- Tools importing `@/store/*` are rejected on purpose. Use a tool-kit wrapper (`FavoriteButton`).
- Run it on a folder: `pnpm exec eslint frontend/src/tools/<category>/<slug>`.

### 10. ESLint can't find config or plugins when run inside `frontend/`
There's one config at the root and the ESLint packages are root devDeps. Run `pnpm lint` (or
`pnpm exec eslint <path>`) from the root. Packages intentionally have no `lint` script.

---

## Build & bundle

### 11. The dashboard downloads tool-only code (Slider, Select, a PDF lib…)
A `codeSplitting` group in `frontend/vite.config.ts` matched it. Groups are emitted as eagerly
**modulepreloaded** chunks, so a broad group (all `radix-ui`, all `node_modules`) pulls tool-only
modules into the first page load. Fix: keep only `vendor-react` and `vendor-router`. Check with:
```bash
pnpm build
grep -o 'assets/[^"]*\.js' frontend/dist/index.html          # what loads eagerly
grep -l "SliderThumb" frontend/dist/assets/*.js               # where a tool-only module landed
```

### 12. A new tool has no chunk of its own in `dist/assets/`
`meta.ts` imports `./index` statically, or something outside the tool imports the tool. Only
`lazy(() => import('./index'))` is allowed (ESLint enforces it). The chunk is named after the folder.

### 13. Vite 8 ignores `manualChunks` / `advancedChunks`
Vite 8 uses Rolldown: configure `build.rolldownOptions.output.codeSplitting.groups` (`manualChunks` is
deprecated and ignored when `codeSplitting` is set).

---

## Tests

### 14. `window.matchMedia is not a function`, `ResizeObserver is not defined`, `scrollIntoView` errors
jsdom gaps (hit via sonner, Radix ScrollArea, and cmdk). The polyfills live in `frontend/src/test/setup.ts`;
add new ones there, not in individual tests.

### 15. A `navigator.clipboard.writeText` spy is never called
`userEvent.setup()` installs its own clipboard stub. Call `userEvent.setup()` **first**, then
`vi.spyOn(navigator.clipboard, 'writeText')`.

### 16. The store leaks state between tests
`setup.ts` clears `localStorage`, but the in-memory Zustand store persists. Add
`beforeEach(() => usePreferences.setState(defaultPreferences))`.

### 17. The registry test fails after adding a tool
Usually: `slug` ≠ folder name, fewer than 2 keywords, an invalid category, or `component` isn't
`lazy(...)`. The failing assertion names the tool.

---

## Runtime / browser

### 18. The theme flashes (light → dark) on page load
The inline script in `frontend/index.html` reads `localStorage['tools-preferences'].state.theme`. If
the storage key or persisted shape changed, update the script (see `recipes.md` §5).

### 19. "Failed to fetch dynamically imported module" after a deploy
An old tab requested a chunk hash that no longer exists. `ToolErrorBoundary` detects this and
offers "Reload page". `index.html` is served `no-cache` and missing `/assets/*` return 404 (not HTML).
Expected behaviour; nothing to fix unless it happens on fresh loads.

### 20. `btoa` throws `InvalidCharacterError` on emoji/Unicode
`btoa` accepts only Latin-1. Encode with `TextEncoder` first (see `base64-codec/logic.ts`).

### 21. `JSON.parse` error positions differ between browsers
V8, Firefox, and Safari word errors differently, and Safari omits positions. `json-formatter` uses its own
`locateJsonError` scanner for consistent line/column. Reuse that approach (copied, not imported)
for other parsers.

### 21b. A Web Worker fails to start only under `pnpm dev` (HTTP 504 "Outdated Optimize Dep")
Symptom: a tool's worker errors immediately in dev (e.g. Image to SVG: "worker failed to start"), but the production
build works. Cause: Vite's dependency scan does not follow `new Worker(new URL('./worker.ts', import.meta.url))`, so an
npm package imported only from a worker is discovered late and re-optimized; the worker keeps importing the old `?v=`
hash and gets a 504. Fix: add the package to `optimizeDeps.include` in `frontend/vite.config.ts` (done for
`imagetracerjs`). Workers that import only local modules are unaffected. A dev-server restart clears it temporarily.

### 21c. A flip button's icon shows the other flip (lucide-react 1.x)
Symptom: "Flip horizontally" shows carets pointing at a horizontal line, which reads as upside down. Cause: in
lucide-react 1.x, `FlipHorizontal2` and `FlipVertical2` are aliases of `CaretsToAxisDashedHorizontal` and
`CaretsToAxisDashedVertical`, which are named after the line they draw, not the flip. (The plain `FlipHorizontal`
points the other way, at `SquareAxisDashedVertical`.) Fix: for a mirror left to right import
`CaretsToAxisDashedVertical`, and for upside down `CaretsToAxisDashedHorizontal`. For any icon that shows a direction,
check what it draws, not its name: an alias file in `node_modules/lucide-react/dist/esm/icons/<name>.mjs` names its
target. Found in Photo Collage and Image Cropper (Batch 3.10.1).

---

## Deployment

### 22. Security headers missing on `/assets/*` or `/index.html`
nginx doesn't inherit server-level `add_header` into a location that declares its own. Repeat the
headers in that location (`deploy/nginx.conf` already does this for `/assets/` and `= /index.html`).

### 23. Container is `unhealthy` or serves 404s for deep links
`deploy/nginx.conf` isn't mounted (the image has no custom config, so there's no `/healthz` and no SPA
fallback). Run via compose, or mount the file yourself. With `read_only: true`, any new writable
path nginx needs must be added to `tmpfs`.

### 24. Docker build fails at `pnpm install --frozen-lockfile`
The lockfile is out of date: run `pnpm install` at the root and commit `pnpm-lock.yaml`. Also check
the build context is the repo root (`-f frontend/Dockerfile .`), not `frontend/`.

### 24b. `docker compose build` fails: "additional privileges requested: pass --allow=fs.read=backend\Dockerfile"
Seen with Compose v5.6 + buildx 0.38 (bake) in Git Bash on Windows when the shell sits in a lowercase `/c/...`
path; the same command works from `/C/...` or PowerShell. Fix: run Compose from the Windows-form path, e.g.
`(cd "$(pwd -W)" && docker compose ...)`; the `dcd` helper in `README.md` does this.

---

## Agent tooling notes

### 25. Backslashes vanish when writing files through a shell heredoc
On this Windows + Git Bash setup, a heredoc collapsed `\\` to `\` (this broke the regexes in
`vite.config.ts` once). Prefer the editor/file-write tool for files containing backslashes or regex,
and re-read regex lines after shell edits.

### 26. shadcn CLI output imports `cn` from the npm package `"cn"` and adds `next-themes`
The CLI mis-resolved the `utils` alias. Fix the imports to `@/lib/utils` and remove the extra
packages (`recipes.md` §2).
