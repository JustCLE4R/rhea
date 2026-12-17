# Tool Development Contract

> **Related:** [recipes.md](recipes.md) · [ui-ux-and-accessibility.md](ui-ux-and-accessibility.md) · [testing.md](testing.md) · [codebase-reference.md](codebase-reference.md) · [performance-and-dependencies.md](performance-and-dependencies.md). Index: [README.md](README.md).

The exact contract for creating, isolating, testing and auto-registering mini-tools. Follow it
literally; the registry test and ESLint enforce most of it. Quick start: `recipes.md` §1.

---

## 1. Anatomy of a tool

```text
frontend/src/tools/<category>/<slug>/
├── meta.ts          REQUIRED  Lightweight metadata + lazy loader (bundled eagerly)
├── logic.ts         REQUIRED  Pure TypeScript business logic (no React)
├── logic.test.ts    REQUIRED  Vitest tests for logic.ts
├── index.tsx        REQUIRED  Default-exported UI component (its own lazy chunk)
├── index.test.tsx   OPTIONAL  Testing Library interaction tests
└── *.ts / *.tsx     OPTIONAL  Extra private modules/subcomponents (stay inside the folder)
```

`<category>` must match `toolMeta.category` (`developer`, `productivity`, `generators`, `image`, …),
and `<slug>` is lowercase kebab-case (`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`), must equal the inner folder
name, and becomes the URL `/tools/<slug>`. **Never rename a slug or id once shipped:** users'
favorites, recents and bookmarks reference them.

### Reference implementations (copy patterns from these)
| Tool | Shows how to… |
| --- | --- |
| `json-formatter` | Live text transform with `useDeferredValue` + `useMemo`, a `Select` option, `Switch` toggles, valid/invalid status, "Load sample" action, located error messages, download output |
| `base64-codec` | Mode switching with `Tabs`, dependent toggles (disabled in one mode), "Swap" action, decode error surfacing |
| `password-generator` | Non-text UI (sliders, switch list, result list), regenerate-on-change **in event handlers** (no effects), injectable randomness for tests, Zod-validated options, strength badge |

---

## 2. File rules

### `meta.ts` (critical: bundled into the dashboard for every user)
```ts
import { lazy } from 'react';
import { Braces } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'json-formatter',                 // = slug; stable forever
  slug: 'json-formatter',               // = folder name
  name: 'JSON Formatter & Validator',   // display name (unique, Title Case)
  shortDescription: 'Pretty-print, minify, sort keys, and validate JSON with precise error locations.',
  description: 'Longer sentence or two shown in the tool header.',
  category: 'developer',                // must be a ToolCategory
  keywords: ['json', 'format', 'beautify', 'minify', 'validate'], // ≥2; synonyms people type
  icon: Braces,                         // exactly one lucide icon
  executionMode: 'browser',             // 'browser' | 'server-sync' | 'server-async'
  component: lazy(() => import('./index')),
};
```
- Allowed imports: **only** `react` (for `lazy`), `lucide-react`, `@/registry/types`.
- Allowed dynamic import: **only** `'./index'`.
- Forbidden: `./logic`, any npm library, CSS, UI components, constants from other files.
- Field guidance: `shortDescription` ≤ ~90 chars (card, two lines max); `keywords` should include
  verbs and synonyms ("beautify", "prettify") and common misspellings if relevant. The category
  name is searched automatically, so don't repeat it.

### `logic.ts`
- Pure, deterministic functions: inputs + options in, typed result out. **Never throw for user
  input errors.** Return `{ output, error }`-style results:
  ```ts
  export interface TransformResult { output: string; error: string | null }
  ```
  (Richer error types are fine, e.g. `JsonErrorInfo { message, line?, column? }`.)
- Empty input → empty output and no error (UI shows its empty state, not a red banner).
- Export `DEFAULT_*_OPTIONS` constants and `SAMPLE_*` data so the UI and tests share them.
- No React, no `@/components/*` (ESLint-enforced). Browser APIs (`TextEncoder`, `crypto`, `atob`)
  are fine. Inject non-determinism (randomness, time) as optional parameters for testability
  (see `RandomSource` in `password-generator/logic.ts`).
- Validate options with Zod when they come from UI controls or URL params.
- Keep it Worker-friendly (no DOM access) so heavy logic can move into a Web Worker later.

### `logic.test.ts`
Cover: happy paths, every option, **empty input**, whitespace-only input, malformed input with
the exact error message/location, Unicode/emoji, boundary values (min/max), large inputs where
relevant, and security-sensitive edge cases (e.g. the `__proto__` key in JSON).

### `index.tsx`
```tsx
export default function JsonFormatterTool() {           // default export, named <Pascal>Tool
  const [input, setInput] = useState('');
  const deferred = useDeferredValue(input);              // keeps typing smooth on large input
  const result = useMemo(() => formatJson(deferred, opts), [deferred, opts]);
  return (
    <ToolPageShell meta={toolMeta} onReset={reset} actions={<Button …>Load sample</Button>}>
      <SplitPane>
        <CodeEditor label="Input" language="json" value={input} onChange={setInput} error={…} errorLine={result.error?.line} />
        <CodeEditor label="Output" language="json" value={result.output} readOnly downloadFileName="data.json" />
      </SplitPane>
    </ToolPageShell>
  );
}
```
- Always wrap in `<ToolPageShell meta={toolMeta}>` (import `toolMeta` from `./meta`; that's allowed). Its children are
  stacked with `gap-6`, so pass sections as siblings; don't add top-level `mt-*`/`mb-*` margins for spacing.
- **Use `CodeEditor` for code, markup, and structured config:** any panel editing or displaying JSON, SQL, XML/SVG, HTML, YAML, TOML, CSV, TypeScript, JavaScript, Markdown, `.env`, or CSS must use `@/components/tool-kit/CodeEditor` with the matching `language` prop (and pass `errorLine` when the parser reports a 1-based line number). Keep `CodeTextarea` for plain, unstructured text only. Never import `@codemirror/*` directly in `meta.ts` or app shell files — rely on `CodeEditor`'s dynamic `language-loaders.ts`.
- State is local. Derive outputs with `useMemo`. If an output must be regenerated (randomness),
  do it **in the event handler** that changes the options, never with `setState` inside `useEffect`
  (the React Compiler lint rule `react-hooks/set-state-in-effect` fails the build).
- Provide `onReset` that restores all defaults.
- Heavy npm dependencies (pdf-lib, exifr, CodeMirror, …) may be imported **only** here, in
  `logic.ts`, or in other files inside the tool folder. They then stay inside the tool's chunk.
- Use `useId()` for label/input ids; follow the UI conventions in `frontend.md` §6.

---

## 3. Registry types (`frontend/src/registry/types.ts`)

```ts
export type ToolCategory =
  | 'developer' | 'productivity' | 'generators' | 'image' | 'pdf' | 'media' | 'network' | 'ai';

export type ExecutionMode = 'browser' | 'server-sync' | 'server-async';

export interface ToolDefinition {
  id: string; slug: string; name: string; shortDescription: string; description: string;
  category: ToolCategory; keywords: string[]; icon: LucideIcon; executionMode: ExecutionMode;
  component: LazyExoticComponent<ComponentType>;
}

export interface CategoryMeta { id: ToolCategory; name: string; description: string; icon: LucideIcon }
```
Category display metadata (name, description, icon, order) lives in `registry/categories.ts`.
Adding a category: `recipes.md` §3.

---

## 4. Auto-registry (`frontend/src/registry/index.ts`)

Written once; **never list tools manually**. It exports:

| Export | Purpose |
| --- | --- |
| `toolRegistry` | All tools, sorted by `name` |
| `toolMap` / `getToolBySlug(slug)` | Lookup by slug (used by `ToolHostPage`) |
| `getToolById(id)` / `resolveToolIds(ids)` | Resolve stored favorites/recents in order, silently dropping removed tools |
| `getToolsByCategory(cat)` | Category page |
| `categoryCounts` | Every category in display order with `count` (sidebar, pills, palette) |
| `searchTools(query, tools?)` | Case-insensitive search over name, descriptions, category, keywords; **every** whitespace-separated term must match |

### Registry integrity test (`registry/index.test.ts`), which automatically covers every new tool
- At least one tool; unique `id` and `slug`; kebab-case `id`/`slug`.
- `category` exists in `categories.ts`; `executionMode` is valid.
- Non-empty `name`, `shortDescription`, `description`; ≥2 non-empty `keywords`.
- `component` is a `React.lazy` component.
- Every `tools/<category>/<slug>/meta.ts` parent category folder equals `toolMeta.category`, and its inner folder name equals `toolMeta.slug`.
- Registry sorted by name; helpers behave (lookups, `resolveToolIds`, counts, search).

---

## 5. Enforced boundaries (`eslint-rules/tool-boundaries.js`)

Configured in the root `eslint.config.js` as `'local/tool-boundaries': ['error', { srcDir: <frontend/src> }]`.

| Situation | Result | Message starts with |
| --- | --- | --- |
| Tool imports another tool (relative or alias) | ❌ | `Tool 'a' must not import from tool 'b'` |
| Tool uses a relative import that leaves its folder (e.g. `../../lib/x`) | ❌ | `Relative imports must stay inside the tool folder` |
| Tool imports `@/store/*`, `@/pages/*`, `@/app/*`, `@/registry` (index) | ❌ | `Tools may only import '@/components/*', '@/lib/*', '@/registry/types', '@rhea/shared', or npm packages` |
| `meta.ts` imports anything but `react`, `lucide-react`, `@/registry/types` | ❌ | `meta.ts must stay lightweight` |
| `meta.ts` lazy-imports anything but `./index` | ❌ | `meta.ts may only lazy-load './index'` |
| `logic.ts` imports `react`, `react-dom`, `@/components/*` | ❌ | `logic.ts must be pure TypeScript` |
| App code imports a tool module | ❌ | `App code must not import tool modules directly` |
| Anything imports `@/tools/*` (except `registry/index.ts`) | ❌ | `no-restricted-imports`: `Never import tool modules via @/tools` |
| Tool imports `@/components/*`, `@/lib/*`, `@/registry/types`, `@rhea/shared`, npm | ✅ | n/a |

If a tool needs something from `@/store` (e.g. favorites), use a tool-kit component that wraps it
(like `FavoriteButton`) rather than importing the store in the tool.

---

## 6. Scaffolder (`scripts/create-tool.mjs`)

```bash
pnpm create-tool <slug> [--name "Tool Name"] [--category <cat>] [--description "…"] [--mode browser|server-sync|server-async]
pnpm create-tool --help
```
- Validates the slug format and that the folder doesn't exist; validates the category by
  **parsing the `ToolCategory` union from `registry/types.ts`** (single source of truth) and the mode.
- Interactive terminal: prompts for missing slug, name, and category. Non-interactive (agents/CI):
  name defaults to Title Case of the slug, category to `developer`. **Agents should always pass
  `--name` and `--category` explicitly.**
- Generates lint-clean, passing `meta.ts` (Wrench icon, keywords from slug + category),
  `logic.ts` (`transform()` trim placeholder), `logic.test.ts`, `index.tsx`
  (`ToolPageShell` + `SplitPane` + two `CodeTextarea`s).
- After scaffolding, **replace** the placeholder icon, description, keywords, logic and tests.

---

## 7. Definition of done for a tool

1. Folder `frontend/src/tools/<category>/<slug>/` contains `meta.ts`, `logic.ts`, `logic.test.ts`, `index.tsx`; `<category>` = `toolMeta.category` and `<slug>` = `toolMeta.slug`.
2. **No file outside `frontend/src/tools/<category>/<slug>/` changed** to register or render it.
3. No imports from other tool folders; ESLint is clean.
4. Empty state, invalid input, very large input, mobile viewport, and dark mode all handled
   (archetype, states and accessibility: `ui-ux-and-accessibility.md`; untrusted input, HTML,
   files, crypto: `security-and-privacy.md`; tool chunk ≤ 50 KB gzip: `performance-and-dependencies.md` §2).
5. Structured code/markup/config panels use `CodeEditor` with the matching `language` prop (never a raw monochrome `<textarea>`), and language grammars stay dynamically loaded in async chunks.
6. Logic tests cover the cases in §2; the registry test passes automatically.
7. `pnpm check` passes, and `frontend/dist/assets/<slug>-*.js` exists.
8. If the tool introduced a new reusable pattern, consider promoting it to `tool-kit/` (separate
   change, with tests) and document it in `codebase-reference.md`.
9. Tick the tool in `docs/plan.md` if it was on the backlog.

### Self-review checklist (paste into your final message)
- [ ] `meta.ts` imports only react / lucide-react / registry types
- [ ] No `setState` in effects; outputs derived via `useMemo` or handler updates
- [ ] Code/structured-data panels use `CodeEditor` with the right `language` prop (`CodeTextarea` for plain text only)
- [ ] Inputs labelled; errors `role="alert"`; icon buttons have `aria-label`
- [ ] Copy/Download use tool-kit components
- [ ] Reset restores every option
- [ ] Own chunk present in `dist/assets/`
