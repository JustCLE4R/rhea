# Frontend Guide: Stack, Configuration, Shell & Conventions

> **Related:** [codebase-reference.md](codebase-reference.md) · [ui-ux-and-accessibility.md](ui-ux-and-accessibility.md) · [performance-and-dependencies.md](performance-and-dependencies.md) · [testing.md](testing.md). Index: [README.md](README.md).

Describes `frontend/` (`@rhea/frontend`) **as built**. For exact function and prop signatures,
see `codebase-reference.md`. For step-by-step changes, see `recipes.md`.

---

## 1. Stack & versions

| Concern | Choice (version) | Notes |
| --- | --- | --- |
| Package manager | pnpm **12** workspace | Pinned in root `package.json` → `packageManager` |
| Language | TypeScript **~6.0.3** (root devDep) | **Do not upgrade to 7.x**: typescript-eslint requires `<6.1` |
| UI runtime | React **19** + react-dom 19 | StrictMode on |
| Build | Vite **8** (Rolldown) + `@vitejs/plugin-react` 6 | Code splitting via `build.rolldownOptions.output.codeSplitting` |
| Styling | Tailwind CSS **v4** via `@tailwindcss/vite` | **No** `tailwind.config.js` / `postcss.config.js` |
| Components | shadcn/ui (new-york, zinc) on `radix-ui` umbrella package | Generated into `src/components/ui/` |
| Animations | `tw-animate-css` | Imported in `index.css` |
| Icons | `lucide-react` | One icon per tool in `meta.ts` |
| Code editor | CodeMirror **6** (`@codemirror/*`, `@lezer/highlight`) | Lazy-loaded via `tool-kit/CodeEditor`; grammars loaded dynamically on demand |
| Command palette | `cmdk` (via shadcn `command`) | ⌘K / Ctrl+K / `/` |
| Toasts | `sonner` (via shadcn `sonner`) | Themed from our store, not `next-themes` |
| Routing | `@tanstack/react-router` (code-based) | No file-based router plugin |
| Global state | `zustand` 5 + `persist` | Preferences only |
| Validation | `zod` **4** | Also used by `@rhea/shared` (single deduped copy) |
| Tests | Vitest 5, Testing Library (react, dom, user-event, jest-dom 8), jsdom | Config lives in `vite.config.ts` |
| Lint | ESLint 10 flat config (root), typescript-eslint strict + stylistic, react-hooks 7 | React Compiler rules are on |

---

## 2. Configuration files (what each one does)

| File | Key facts |
| --- | --- |
| `frontend/vite.config.ts` | Plugins `react()`, `tailwindcss()`. Alias `@` → `src` (via `import.meta.dirname`). `build.target: 'es2023'`. Vendor groups `vendor-react` (react, react-dom, scheduler) and `vendor-router` (@tanstack) **only**. `test` block: jsdom, `src/test/setup.ts`, `src/**/*.test.{ts,tsx}`, `restoreMocks`. |
| `frontend/tsconfig.json` | Solution file: references `tsconfig.app.json` + `tsconfig.node.json`; declares `paths` for editors/shadcn. |
| `frontend/tsconfig.app.json` | Extends `../tsconfig.base.json`. `lib: ES2023, DOM, DOM.Iterable`, `jsx: react-jsx`, `types: ["vite/client"]`, `paths: { "@/*": ["./src/*"] }`. **No `baseUrl`** (deprecated in TS 6). |
| `frontend/tsconfig.node.json` | Extends base; `types: ["node"]`; includes only `vite.config.ts`. |
| `tsconfig.base.json` (root) | `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals/Parameters`, `verbatimModuleSyntax`, `erasableSyntaxOnly` (no enums/namespaces/parameter properties), `noImplicitOverride`, `moduleResolution: bundler`, `noEmit`. |
| `frontend/components.json` | shadcn config. Aliases: `utils` → `@/lib/utils`, `ui` → `@/components/ui`, `hooks` → `@/lib/hooks`. |
| `frontend/src/index.css` | `@import "tailwindcss"; @import "tw-animate-css";`, `@custom-variant dark (&:is(.dark *))`, `@theme inline` token mapping, `:root` / `.dark` OKLCH variables, reduced-motion rule. |
| `frontend/index.html` | Inline script that sets `.dark` on `<html>` before React mounts (reads `localStorage['tools-preferences'].state.theme`). |

### TypeScript strictness implications (write code accordingly)
- `noUncheckedIndexedAccess`: `arr[i]` is `T | undefined`. Use `?? fallback`, guards, or destructuring with checks.
- `verbatimModuleSyntax`: type-only imports must use `import type` / inline `type` (ESLint autofixes this).
- `erasableSyntaxOnly`: no `enum`, `namespace`, or constructor parameter properties. Use union types and `as const`.
- `noImplicitOverride`: class members that override (e.g. `render` in error boundaries) need `override`.

---

## 3. App shell behaviour

| Area | Component(s) | Behaviour |
| --- | --- | --- |
| Layout | `layout/AppShell.tsx` | Skip link; desktop sidebar + sticky top bar + `<main>` (`max-w-7xl`) + bottom `Footer`; mobile `Sheet` drawer; hosts `CommandSearch` and `SettingsDialog` open-state. |
| Footer | `layout/Footer.tsx` | Subtle `1px` top-border workspace bar pinned to the bottom of `AppShell`: brand mark, local-privacy reassurance, live tool count, and clickable `⌘K` / `Ctrl K` quick-jump trigger. |
| Sidebar | `layout/Sidebar.tsx`, `layout/SidebarNav.tsx` | Desktop (`md+`). `w-60` expanded / `w-14` icon rail (persisted `sidebarCollapsed`; tooltips when collapsed). Sections: Dashboard, Favorites (empty hint), Categories with live counts (**empty categories hidden**). Active links styled via `data-[status=active]`. The same `SidebarNav` renders in the mobile drawer (`onNavigate` closes it). |
| Top bar | `layout/TopBar.tsx` | Mobile hamburger + brand; desktop collapse toggle; search trigger with `⌘K`/`Ctrl K` hint; `ThemeToggle`; Settings button. |
| Command palette | `layout/CommandSearch.tsx` | `⌘K`/`Ctrl+K` toggles; `/` opens when focus isn't in an input. Empty query shows Favorites + Recently used, then All tools and Categories. Matching uses cmdk fuzzy scoring over name, descriptions, category id/name, and keywords (passed as `keywords`). Item values are prefixed (`favorite:`, `recent:`, `category:`, `nav:`) so duplicates across groups stay unique. Enter navigates to `/tools/$slug`. |
| Dashboard | `pages/DashboardPage.tsx` | Header + filter input (URL `?q=`), Favorites and Recently used chip rows (hidden while filtering), category pills (URL `?category=`; empty categories hidden) + execution mode pills (`Local` / `Server` via URL `?mode=local\|server`; counts cross-filter live), `ToolGrid`, empty state with "Clear filters". |
| Category page | `pages/CategoryPage.tsx` | `/category/$category`; unknown id → not-found; empty category → empty state. |
| Tool host | `pages/ToolHostPage.tsx` | See `architecture.md` §5. |
| Settings | `layout/SettingsDialog.tsx` | Theme radio group; Export JSON (`tools-preferences-YYYY-MM-DD.json`); Import JSON (≤256 KB, Zod-validated, toasts errors); Clear recently used. |
| 404 | `pages/NotFoundPage.tsx` | Router `notFoundComponent`; also reused for unknown tools/categories with custom title/description. |
| Document titles | `ToolPageShell` → `"<Tool> · Tools"`; Dashboard → `SITE_NAME`; Category → `"<Category> tools · Rhea"` |

### Routes (`src/app/router.tsx`)

| Path | Component | Search params |
| --- | --- | --- |
| `/` | `DashboardPage` | `q?: string` (≤200 chars), `category?: ToolCategory`, `mode?: 'local' \| 'server'` (invalid values dropped) |
| `/category/$category` | `CategoryPage` | none |
| `/tools/$slug` | `ToolHostPage` | none defined yet (tools may add their own later; see `recipes.md` §8) |
| anything else | `NotFoundPage` | n/a |

Router options: `defaultPreload: 'intent'`, `scrollRestoration: true`. `createAppRouter({ history })`
exists so tests can inject `createMemoryHistory`. Route typing is registered globally through
`declare module '@tanstack/react-router' { interface Register { router: typeof router } }`, so
`<Link to="/tools/$slug" params={{ slug }}>` is type-checked everywhere.

---

## 4. Tool-kit (`src/components/tool-kit/`): what to use when

Every tool composes these so UX stays uniform. Prop details: `codebase-reference.md` §3.

| Component | Use it for |
| --- | --- |
| `ToolPageShell` | **Required** wrapper of every tool UI: breadcrumb, icon, title, description, category + execution badges, favorite toggle, optional `actions` (e.g. "Load sample") and `onReset` (renders a Reset button). Sets `document.title`. |
| `SplitPane` | Input/output side-by-side on `lg+`, stacked on mobile. |
| `CodeEditor` | **Required for structured data, code, markup, and config.** Lazy-loaded CodeMirror 6 editor with language badge, char/line/byte stats, Clear, Copy, optional Download, inline error banner, and `errorLine` row highlighting. |
| `CodeTextarea` | Plain-text monospace `<textarea>` input or read-only output for unstructured text (Base64, raw strings, URLs, hashes, word counters). Shows char/line/byte counts, Clear, optional Download, Copy, and error banner (`role="alert"`). |
| `OptionsBar` / `SelectOption` / `ToggleOption` | Standard bordered strip and labelled select/switch controls for tool options. |
| `CopyButton` | Copy any string. Checkmark for 1.5 s + toast. Icon-only unless `label` is given. Disabled when the value is empty. |
| `FileDropzone` | Drag-and-drop + click/keyboard file picking with `accept`/`maxSizeBytes` validation. Use it for future image/PDF/media tools. |
| `ExecutionModeBadge` | "Local"/"Server" pill (`short`) or descriptive badge (`long`). |
| `FavoriteButton` | Star toggle wired to the store (`icon` or `labeled`). |
| `ToolErrorBoundary` / `ToolSkeleton` | Used by `ToolHostPage`. Tools don't render these themselves. |

### `CodeEditor` vs. `CodeTextarea` (decision rule & architecture)
- **Use `CodeEditor`** whenever a panel edits or displays structured code, config, or markup:
  - `CodeLanguage`: `'plain' | 'json' | 'sql' | 'xml' | 'html' | 'yaml' | 'toml' | 'csv' | 'typescript' | 'javascript' | 'markdown' | 'env' | 'css'`
  - Key props: `label`, `value`, `onChange?`, `language`, `sqlDialect?` (`'postgresql' | 'mysql' | 'sqlite' | 'sql'`), `readOnly?`, `placeholder?`, `minHeight?`, `maxHeight?`, `minHeightClassName?`, `lineNumbers?` (default `true`), `wordWrap?` (default `true`), `error?`, `errorLine?` (1-based offending line highlighted softly in red), `downloadFileName?`, `downloadMimeType?`, `copyable?`, `actions?`.
  - Helper: `detectLanguageFromFilename(filename: string): CodeLanguage` maps extensions (`.json`, `.sql`, `.xml`, `.svg`, `.html`, `.yml`, `.yaml`, `.toml`, `.csv`, `.ts`, `.tsx`, `.js`, `.md`, `.env`, `.css`, etc.) to `CodeLanguage`.
  - **Dynamic grammar loading:** `CodeEditor.tsx` lazy-loads `CodeEditorInner.tsx` via `React.lazy`, and `language-loaders.ts` imports each grammar on demand (`async () => import(...)`) so opening `json-formatter` downloads only the JSON grammar and never pulls SQL, XML, or Markdown into the bundle. Never import `@codemirror/*` in `meta.ts`, `AppShell`, `DashboardPage`, or `registry/`.
  - **Light & dark syntax theme:** powered by semantic `--syntax-*` OKLCH CSS variables in `src/index.css` (`:root` and `.dark`) plus a `MutationObserver` on `html.dark` so keywords/tags, property keys/attributes, strings, numbers, booleans/null, comments, operators, and invalid tokens switch themes instantly with high contrast.
- **Use `CodeTextarea`** only for plain, unstructured text (e.g. Base64 text, URL encoding, hash text input, plain string escaping, word/line utilities) where language syntax coloring does not apply.

---

## 5. Preferences, theme & zero-FOUC

- Store: `frontend/src/store/preferences.ts` (`usePreferences`). Persist key **`tools-preferences`**
  (`PREFERENCES_STORAGE_KEY`), `version: 1`, `partialize` keeps only data fields, and a custom
  `merge` validates stored data with Zod (corrupt values are ignored, recents re-capped at 8).
- Theme: `'system' | 'light' | 'dark'`. `providers.tsx` → `ThemeSync` applies `.dark` on change
  and follows OS changes while in `system` mode. `index.html`'s inline script applies it *before*
  first paint. **If you change the storage key or the `{ state: { theme } }` shape, update that
  script too** and bump the persist `version` (add a `migrate`).
- Select store slices individually (`usePreferences((s) => s.theme)`) to avoid re-renders; outside
  React, use `usePreferences.getState()`.

---

## 6. Design system & UI conventions

- **Aesthetic:** compact, high-craft developer workspace (Linear / Raycast / Vercel). 1px borders,
  `rounded-lg` cards, `shadow-xs`, no marketing hero sections.
- **Tokens:** use semantic Tailwind classes backed by CSS variables: `bg-background`, `bg-card`,
  `text-muted-foreground`, `border`, `bg-accent`, `text-destructive`, plus custom **`text-success`**
  and **`text-warning`** (and `/10`, `/30` opacity variants for tinted badges). Never hard-code hex
  colors. Exception: the favorite star uses `amber-400`.
- **Typography:** `font-sans` (Inter → system UI), `font-mono` (JetBrains Mono → ui-monospace) for
  code and data; `tabular-nums` for counters. No web fonts are loaded; fallbacks are intentional.
- **Spacing/layout:** tool body `flex flex-col gap-4`; option bars use
  `rounded-lg border bg-card px-4 py-3` with `flex flex-wrap gap-x-6 gap-y-3`.
- **Icons:** lucide, `aria-hidden` when decorative; icon-only buttons need `aria-label` (and `title`).
- **Accessibility:** every input has a `<Label htmlFor>` (use `useId()`), errors use `role="alert"`,
  live status uses `role="status"`/`aria-live="polite"`, toggle buttons use `aria-pressed`.
- **Dark mode:** check both themes; tinted states use the token + opacity pattern so both work.
- **Responsive:** design mobile-first; `SplitPane` handles stacking. Avoid fixed widths on content.
- **Toasts:** `import { toast } from 'sonner'`; `toast.success` / `toast.error`. Keep them short.

---

## 7. Bundle-splitting rules

- Each tool's `index.tsx` (and everything only it imports) becomes `dist/assets/<slug>-<hash>.js`.
- Shared tool-only dependencies (e.g. Radix Switch used by several tools) end up in lazy shared
  chunks. Rolldown handles this automatically.
- `vendor-react` and `vendor-router` are the **only** manual groups. Add a group only for a library
  that the **shell** always loads. Never add a group matching tool-only libraries or all of
  `node_modules`, because groups are preloaded eagerly (`troubleshooting.md` §3).
- Verify after adding a heavy dependency: `pnpm build`, then confirm that library's code isn't in
  `index-*.js` or a `vendor-*` chunk (grep for a distinctive identifier).

---

## 8. Testing setup

> Full testing patterns (browser APIs, timers, files, integration): `testing.md`.
> UX archetypes and the accessibility checklist: `ui-ux-and-accessibility.md`.

- Runner: Vitest (`pnpm test`, or `pnpm --filter @rhea/frontend test:watch`).
- `src/test/setup.ts`: jest-dom matchers, RTL `cleanup`, `localStorage.clear()` after each test,
  and jsdom polyfills (`matchMedia`, `ResizeObserver`, `scrollTo`, `scrollIntoView`). Add new
  polyfills here, not in individual tests.
- Kinds of tests:
  - `tools/<slug>/logic.test.ts`: pure logic (required).
  - `components/tool-kit/tool-kit.test.tsx`: shared components.
  - `store/preferences.test.ts`: store + import/export.
  - `registry/index.test.ts`: registry integrity (auto-covers every new tool).
  - `app/app.test.tsx`: integration through the real router (`createAppRouter` + memory history).
- Conventions: query by role/label (`getByRole('button', { name: /copy/i })`); use
  `userEvent.setup()` **before** spying on `navigator.clipboard` (user-event installs its own
  clipboard stub); reset the store with `usePreferences.setState(defaultPreferences)` in `beforeEach`.
