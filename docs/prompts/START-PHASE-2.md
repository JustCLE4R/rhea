# Prompt: Phase 2 — Browser Developer & Productivity Tools

Copy everything below the line. Optionally narrow the tool list.

---

Read `AGENTS.md`, `docs/agent/03-tool-development.md`, `docs/agent/08-recipes.md`, and the
Phase 2 section of `docs/agent/06-roadmap-and-tasks.md`.

Build these Phase 2 tools, **one at a time**, each following `docs/prompts/ADD-NEW-TOOL.md`
exactly (scaffold with `pnpm create-tool`, edit only that tool's folder, full logic tests):
[list the tools and slugs from `06` Phase 2, e.g. `jwt-decoder`, `url-codec`, `uuid-generator`, `hash-generator`]

Rules:
- All tools use `executionMode: 'browser'`.
- Run `pnpm check` after **each** tool; don't start the next tool while checks fail.
- If you notice the same UI pattern in 3+ tools (e.g. the options bar), propose promoting it to
  `frontend/src/components/tool-kit/` as a **separate** change with tests. Don't refactor tools
  silently.
- Heavy libraries (sql-formatter, yaml, papaparse, DOMPurify, a diff lib) go only inside the tool
  that needs them; verify they don't appear in `index-*.js` after `pnpm build`.
- Tick each finished tool in `06-roadmap-and-tasks.md` and update `AGENTS.md` §1.

Final report: a table of tools (slug, chunk size, test count), the overall `pnpm check` result,
and any tool-kit promotion you recommend.
