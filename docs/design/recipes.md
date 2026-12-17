# Recipes (step-by-step how-tos)

> **Related:** [codebase-reference.md](codebase-reference.md) · [tools.md](tools.md) · [workflow.md](workflow.md). Index: [README.md](README.md).

Each recipe lists the exact commands and files. Run commands from the **repo root**. Finish every
recipe with `pnpm check`.

---

## 1. Add a new tool

1. Pick a unique kebab-case slug, a category (`developer | productivity | generators | image | pdf |
   media | network | ai`), and an execution mode (`browser` unless the backend exists).
2. Scaffold (always pass name and category explicitly):
   ```bash
   pnpm create-tool jwt-decoder --name "JWT Decoder" --category developer --description "Decode JWT header and payload."
   ```
3. Edit **only** `frontend/src/tools/developer/jwt-decoder/`:
   - `meta.ts`: real lucide icon, `shortDescription` (≤90 chars), `description`, ≥2 useful `keywords`.
   - `logic.ts`: pure functions returning `{ output, error }`; export defaults and samples.
   - `logic.test.ts`: happy paths, options, empty, malformed, Unicode, boundaries.
   - `index.tsx`: `ToolPageShell` + tool-kit components; local state; `onReset`.
4. Optionally add heavy deps to the frontend (`pnpm --filter @rhea/frontend add <pkg>`) and
   import them **only** inside the tool folder.
5. `pnpm check`, then confirm the chunk: `ls frontend/dist/assets | grep jwt-decoder`.
6. Smoke test: `pnpm dev`, open `http://localhost:5173/tools/jwt-decoder`, try light/dark and a narrow window.
7. Tick it in `docs/plan.md` if it was on the backlog.
8. Run `pnpm readme:catalog` to regenerate the README tool catalog and counts (the one allowed change
   outside the tool folder; it rewrites only generated parts of `README.md`).

Do **not** touch the router, sidebar, dashboard, search, or registry; they pick the tool up automatically.

---

## 2. Add a shadcn/ui primitive

```bash
cd frontend
pnpm dlx shadcn@latest add accordion -y
cd ..
```
Then **immediately**:
1. Fix the import the CLI may generate: `import { cn } from "cn"` → `import { cn } from "@/lib/utils"`
   (`grep -rn 'from "cn"' frontend/src/components/ui`).
2. Check `frontend/package.json`: remove anything the CLI added that we don't use (seen before: `cn`,
   `next-themes`) with `pnpm --filter @rhea/frontend remove <pkg>`.
3. If the component imports `next-themes` (e.g. `sonner`), rewire it to `usePreferences((s) => s.theme)`.
4. Keep the generated file close to upstream (ESLint relaxes `consistent-type-imports` for `components/ui/`).
5. If only tools use it, verify it doesn't land in the eager bundle after `pnpm build` (`frontend.md` §7).
6. Add it to the primitive list in `codebase-reference.md` §4.

---

## 3. Add a tool category

1. `frontend/src/registry/types.ts`: add the id to the `ToolCategory` union.
2. `frontend/src/registry/categories.ts`: add `{ id, name, description, icon }` at the position it
   should appear (array order = display order everywhere).
3. Nothing else: the sidebar, pills, palette, category page and `create-tool` (which parses the
   union) update automatically. Empty categories are hidden until a tool uses them.
4. Update the category lists in `tools.md`, `codebase-reference.md`, and this file.

---

## 4. Add an API contract to `@rhea/shared`

1. Create or extend a module in `shared/src/` (e.g. `shared/src/uploads.ts`) with Zod schemas and
   inferred types: `export const fooSchema = z.object({…}); export type Foo = z.infer<typeof fooSchema>;`
2. Re-export it from `shared/src/index.ts`.
3. Only `zod` and TypeScript are allowed: no React, no `@/…`, no Node-only APIs (ESLint enforces).
4. Consume it as `import { fooSchema } from '@rhea/shared'` (frontend, later backend).
5. Document it in `codebase-reference.md` §7. `pnpm check` type-checks `shared` too.

---

## 5. Change the preferences store

- **Add an action or derived helper:** edit `frontend/src/store/preferences.ts`, add tests to
  `preferences.test.ts`, document it in `codebase-reference.md` §2.
- **Add a persisted field:**
  1. Add it to `preferencesDataSchema`, `defaultPreferences`, `partialize`, and (if exportable)
     `preferencesExportSchema` / `buildPreferencesExport` / `importPreferences`.
  2. Bump the persist `version` and add a `migrate(persisted, version)` that fills the new field.
  3. Keep it a *preference*. Tool data must never go here (`architecture.md` §2).
- **Change `PREFERENCES_STORAGE_KEY` or the `{ state: { theme } }` shape:** also update the inline
  script in `frontend/index.html`, or users will see a theme flash.

---

## 6. Add a dependency (put it in the right place)

| Dependency is for… | Command |
| --- | --- |
| Frontend runtime (app or a tool) | `pnpm --filter @rhea/frontend add <pkg>` |
| Frontend build/test only | `pnpm --filter @rhea/frontend add -D <pkg>` |
| `shared/` (rare; keep it zod-only if possible) | `pnpm --filter @rhea/shared add <pkg>` |
| Repo-wide tooling (ESLint plugin, TS, script deps) | `pnpm add -Dw <pkg>` |

Never run `npm install` or create a lockfile inside a package. If a version prompt mentions
TypeScript 7, decline (typescript-eslint supports `<6.1`). pnpm 12 may print
"Packages awaiting approval: … skills". That's informational; don't approve it unless asked.

---

## 7. Add or change a tool-kit component

1. Create `frontend/src/components/tool-kit/<Name>.tsx` (one component per file, named export, `<Name>Props` interface).
2. It may use `@/components/ui/*`, `@/lib/*`, `@/store/preferences`, `@/registry/categories`, `@/registry/types`,
   but **not** `@/registry` (index) and never a tool.
3. Add tests in `tool-kit.test.tsx` (or a new `<Name>.test.tsx`); export pure helpers (like
   `matchesAccept`) so they can be unit-tested.
4. Accessibility: labels, `aria-*`, keyboard support.
5. Document props in `codebase-reference.md` §3 and add a row to `frontend.md` §4.
6. If you change props of an existing component, update every tool that uses it in the same change
   (`grep -rn "<Name" frontend/src/tools`).

---

## 8. Bookmarkable tool options via URL search params *(pattern; not implemented yet)*

The dashboard already uses typed search params (`validateSearch` in `router.tsx`). The generic
`/tools/$slug` route has no per-tool schema, so the intended approach is:
- Read with `useSearch({ strict: false })` inside the tool and validate with a Zod schema from the
  tool's `logic.ts` (fall back to defaults on invalid values).
- Write with `useNavigate()` → `navigate({ search: (prev) => ({ ...prev, indent: '4' }), replace: true })`.
- Better: the first implementer should build a typed tool-kit hook (e.g.
  `useToolSearchParams(schema, defaults)`) with tests, then replace this recipe with its usage.
  **Verify the TanStack Router typings when implementing**: this recipe hasn't been compiled yet.

---

## 9. Offload heavy work to a Web Worker *(standard Vite pattern; used by `regex-tester`, `find-and-replace`, `secret-scanner`, `image-to-svg`)*

Keep the worker file inside the tool folder so it ships with the tool (copy `productivity/find-and-replace/` for a ReDoS-safe regex worker with a time limit):
```ts
// frontend/src/tools/<category>/<slug>/index.tsx
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
```
`worker.ts` imports from `./logic` (pure, no DOM, which is why logic must stay DOM-free). Terminate the
worker on unmount. The `tool-boundaries` rule treats `worker.ts` as a normal tool file.

---

## 10. Debug a failing check quickly

```bash
pnpm typecheck                                                              # which package fails?
pnpm exec eslint frontend/src/tools/<category>/<slug>                       # lint one folder
pnpm --filter @rhea/frontend exec vitest run src/tools/<category>/<slug>  # one tool's tests
pnpm --filter @rhea/frontend exec vitest run -t "name of test" # by test name
pnpm build && ls frontend/dist/assets                            # inspect chunks
```
Then look up the symptom in `troubleshooting.md`.

---

## 11. Rebrand / rename the site

Change `SITE_NAME` in `frontend/src/lib/site.ts` and `<title>` in `frontend/index.html`. Brand icon:
`frontend/src/components/layout/Brand.tsx` (`BrandLogo` Modular Nexus SVG) and `frontend/public/favicon.svg`.

---

## 12. Keep the docs current (after any change)

| You changed… | Update |
| --- | --- |
| Project state / phase progress | `AGENTS.md` §1, `docs/plan.md` (tick the batch, then run `node .claude/skills/rhea-plan/scripts/archive-done.mjs`) |
| A batch was added, reordered or split | `docs/plan.md` (Claude Code, the `rhea-plan` skill) |
| The owner said "fix later" | `docs/known-issues.md` |
| You audited finished work | `docs/audits/<date>-<topic>.md` (the `rhea-audit` skill) |
| A public API, props, or store shape | `codebase-reference.md` |
| Folder structure | `AGENTS.md` §3, `architecture.md` §3 |
| Commands/scripts | `AGENTS.md` §4, root `README.md` |
| A convention or a non-obvious decision | `docs/decisions.md` (+ the relevant guide) |
| You hit and solved a non-obvious problem | `troubleshooting.md` |
| Deployment files | `deployment.md` |
| Test setup or a new testing pattern | `testing.md` |
| A new UI pattern or tool archetype | `ui-ux-and-accessibility.md` |
| Security headers, CSP, or handling of untrusted input | `security-and-privacy.md` |
| Bundle sizes (after platform changes) or dependency policy | `performance-and-dependencies.md` §1 |
| Git/CI/release process | `workflow.md` |
| Introduced a new concept or term | `README.md` |
