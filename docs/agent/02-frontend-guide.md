# 02 — Frontend Setup, Design System & Tool-Kit Specification

## 1. Exact Dependency & Tooling Setup (Phase 1)

### pnpm Workspace Monorepo
```yaml
# pnpm-workspace.yaml
packages:
  - "frontend"
  - "shared"
  # Phase 4: add "backend"
```
- **Root** (repo-wide tooling): `package.json` with `pnpm -r` scripts (`dev`, `build`, `typecheck`,
  `test`), `lint` (`eslint .`), `check`, `create-tool`, plus TypeScript/ESLint devDependencies;
  `eslint.config.js` + `eslint-rules/`; `scripts/`; `tsconfig.base.json`; `.vscode/`. Run commands from the root.
- **`frontend/`** (`@utilix/frontend`): only app-specific setup: Vite/Vitest config, `components.json`,
  `tsconfig*.json` (extending `../tsconfig.base.json`), `Dockerfile`, and its own `dev`/`build`/`preview`/`typecheck`/`test` scripts.
- API contract schemas come from `@utilix/shared` (`"workspace:*"`). Never import from `backend/`.

### Vite + Tailwind CSS v4 + shadcn/ui Configuration Rules
Follow these exact steps to prevent the most common Vite + Tailwind v4 + shadcn/ui setup failures:

1. **Tailwind CSS v4:**
   - Install `tailwindcss` and `@tailwindcss/vite`.
   - Do **NOT** create `tailwind.config.js` or `postcss.config.js`.
   - Register `tailwindcss()` inside `frontend/vite.config.ts` alongside `react()`.
   - Start `frontend/src/index.css` with `@import "tailwindcss";` and `@import "tw-animate-css";` followed by shadcn/ui CSS variables (`@theme inline`, `:root`, `.dark`).
2. **TypeScript Path Aliases (`@/*`):**
   - Install `@types/node` as a devDependency in `frontend`.
   - Configure `"paths": { "@/*": ["./src/*"] }` in **BOTH** `frontend/tsconfig.json` AND `frontend/tsconfig.app.json` (include `"baseUrl": "."` if required by shadcn CLI resolution, or verify `tsc -b` passes cleanly without deprecation errors).
   - Mirror the alias in `frontend/vite.config.ts`:
     ```ts
     resolve: {
       alias: {
         '@': path.resolve(__dirname, './src'),
       },
     }
     ```
3. **shadcn/ui Primitives:**
   - Use `sonner` for toast notifications (do NOT use the deprecated shadcn `toast` component).
   - Include core primitives in `src/components/ui/`: `button`, `input`, `textarea`, `card`, `badge`, `dialog`, `command`, `dropdown-menu`, `separator`, `switch`, `slider`, `select`, `tabs`, `tooltip`, `scroll-area`, `skeleton`, `label`, `sonner`.
4. **TanStack Router (Code-Based Routing):**
   - Use `@tanstack/react-router` code-based route tree in `src/app/router.tsx`:
     - `/` -> `DashboardPage`
     - `/category/$category` -> `CategoryPage`
     - `/tools/$slug` -> `ToolHostPage`
     - Catch-all `notFoundComponent` -> `NotFoundPage`
   - Do NOT hardcode individual tool paths manually in `router.tsx`; `ToolHostPage` resolves `$slug` dynamically from `toolMap` in `src/registry/index.ts`.

---

## 2. Visual Design & UX Standards

- **Aesthetic:** Compact, modern, high-craft developer utility workspace (inspired by Linear, Raycast, and Vercel). Crisp 1px borders, clear typographic hierarchy, monospace fonts for code/data inputs, zero marketing fluff.
- **Dark Mode (Zero FOUC):**
  - Support `'system' | 'light' | 'dark'` persisted in Zustand.
  - Inject a tiny synchronous inline `<script>` in `frontend/index.html` `<head>` that reads the stored theme from `localStorage` (falling back to `prefers-color-scheme: dark`) and sets the `dark` class on `<html>` *before* React mounts.
- **Responsive Layout (`AppShell`):**
  - **Desktop:** Sticky top bar (search trigger button showing `Cmd+K` / `Ctrl+K`, theme toggle, settings button) + collapsible left sidebar (Dashboard, Favorites section, Categories with live tool count badges).
  - **Mobile:** Top bar with hamburger button opening a slide-over navigation sheet/drawer; all tool split panes stack vertically cleanly on small screens.
- **Global Command Palette (`CommandSearch`):**
  - Triggered via `Cmd+K` (macOS), `Ctrl+K` (Windows/Linux), or clicking the TopBar search trigger.
  - Searches across `toolRegistry` matching `name`, `description`, `category`, and `keywords`.
  - Shows Favorites and Recently Used tools when query is empty; supports arrow-key navigation and `Enter` to jump directly to `/tools/<slug>`.
- **Dashboard (`DashboardPage`):**
  - Hero-free compact header with inline filter/search input.
  - **Favorites** strip (shown when at least 1 tool is favorited).
  - **Recently Used** strip (shown when at least 1 tool has been visited, max 8 items).
  - **Category Filter Pills** (`All`, `Developer`, `Productivity`, `Generators`, `Image`, `PDF`, `Media`) showing counts; hide empty categories or mark them cleanly.
  - Responsive CSS Grid of tool cards displaying icon, title, short description, category badge, execution mode pill (`Local` / `Server`), and quick star/favorite toggle.
- **Settings Dialog (`SettingsDialog`):**
  - Export preferences (`favorites`, `recentTools`, `theme`) as a downloadable `.json` file.
  - Import preferences from a `.json` file (validated with Zod before applying).
  - Clear Recently Used history button.

---

## 3. Shared Tool-Kit Components (`src/components/tool-kit/`)

Every tool should compose these shared primitives so UX remains uniform across 100+ tools:

1. **`ToolPageShell`**
   - Props: `meta: ToolDefinition`, `actions?: React.ReactNode`, `children: React.ReactNode`.
   - Renders breadcrumb (`Dashboard / Category / Tool Name`), tool icon, title, description, execution badge (`Browser-only` with shield/laptop icon vs `Server`), favorite star button wired to Zustand, optional right-aligned tool actions (e.g. "Reset", "Load Sample"), and content container.
2. **`ToolErrorBoundary`**
   - React class ErrorBoundary wrapping every lazy-loaded tool inside `ToolHostPage`.
   - Catches unexpected render/runtime crashes, displays a clean inline alert with the error message and a **"Reset Tool"** button (which resets boundary state), while keeping sidebar and navigation completely unaffected.
   - Resets automatically when `slug` changes.
3. **`ToolSkeleton`**
   - Clean loading skeleton rendered inside `<Suspense>` while a tool's JS chunk is downloading.
4. **`CopyButton`**
   - Props: `value: string`, `label?: string`, `disabled?: boolean`, `variant?: ...`.
   - Uses `navigator.clipboard.writeText(value)`, displays a checkmark icon for 1.5s, and triggers `toast.success('Copied to clipboard')`.
5. **`SplitPane`**
   - Responsive 2-column grid (`grid-cols-1 lg:grid-cols-2 gap-4`) for side-by-side input/output tools (JSON formatter, Base64, Diff, Markdown preview).
6. **`CodeTextarea`**
   - Monospaced labeled textarea with top toolbar (label, character/line/byte counter, Clear button, optional Download button, optional CopyButton) and optional read-only output mode + error banner styling.
7. **`FileDropzone`**
   - Accessible drag-and-drop + file picker component accepting `accept`, `multiple`, `maxSizeBytes`, and `onFilesSelected(files: File[])`—ready for Phase 3–5 image/PDF/media tools.

---

## 4. ESLint Module Boundary & Bundle Rules

Configure the root `eslint.config.js` (flat config) so:
- Any file matching `frontend/src/tools/**` is **forbidden** from importing relative sibling tool folders (`../<other-tool>/*`) or `@/tools/*` (except within its own folder via `./*`).
- TypeScript strict checks (`noUnusedLocals`, `noUnusedParameters`, `strict: true`) are enabled.
- Production Vite builds split vendor code cleanly and emit a dedicated async chunk for every `src/tools/<slug>/index.tsx`.
