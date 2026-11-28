# Prompt: Add a New Independent Tool (Tools #4 to #100+)

Read `AGENTS.md` and `docs/agent/03-tool-development.md` before writing code. Inspect `frontend/src/tools/json-formatter/` as the canonical reference.

Create a new independent tool in `frontend/src/tools/<slug>/`:

- **Name:** [e.g., JWT Decoder]
- **Slug:** [e.g., jwt-decoder]
- **Category:** [developer | productivity | generators | image | pdf | media | network | ai]
- **Execution Mode:** [browser | server-sync | server-async]
- **Required Features:**
  - [Feature 1]
  - [Feature 2]
  - [Feature 3]

Strict Rules:
1. Create ONLY files inside `frontend/src/tools/<slug>/` (`meta.ts`, `logic.ts`, `logic.test.ts`, `index.tsx`). Do NOT edit router, sidebar, dashboard, or registry files.
2. Keep `meta.ts` ultra-lightweight (no heavy imports) and lazy-load `index.tsx`.
3. Put all business logic in pure TypeScript inside `logic.ts` with thorough Vitest unit tests in `logic.test.ts` (including malformed/empty inputs and edge cases).
4. Never import from another folder inside `frontend/src/tools/`. Reuse shared components from `@/components/tool-kit/` and `@/components/ui/`.
5. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` and confirm the new tool produces its own lazy-loaded JS chunk in `frontend/dist/assets/`.
