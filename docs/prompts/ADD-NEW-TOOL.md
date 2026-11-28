# Prompt: Add a New Tool

Copy everything below the line, fill in the brackets, and give it to your coding agent.

---

Read `AGENTS.md`, `docs/agent/03-tool-development.md`, `docs/agent/08-recipes.md` §1, and
`docs/agent/12-ui-ux-and-accessibility.md` (pick the archetype skeleton) before writing code. If the
tool handles untrusted HTML, files, regexes, or crypto, also read `docs/agent/13-security-and-privacy.md`. Use `frontend/src/tools/developer/json-formatter/` (text transform), `developer/base64-codec` (modes),
or `generators/password-generator` (non-text UI) as the reference implementation closest to this tool.

**Tool to build**
- **Name:** [e.g. JWT Decoder]
- **Slug:** [e.g. jwt-decoder]  (kebab-case; becomes `/tools/<slug>`; never renamed later)
- **Category:** [developer | productivity | generators | image | pdf | media | network | ai]
- **Execution mode:** [browser]  (server modes only once the backend exists)
- **Features:**
  - [Feature 1]
  - [Feature 2]
  - [Feature 3]
- **Allowed extra npm packages (optional):** [e.g. none / `jwt-decode`]

**Steps**
1. Scaffold: `pnpm create-tool <slug> --name "<Name>" --category <category>`.
2. Edit ONLY files inside `frontend/src/tools/<category>/<slug>/`. Do not touch the router, sidebar,
   dashboard, search, registry, or other tools.
3. `meta.ts`: imports only `react` (lazy), one `lucide-react` icon, `type ToolDefinition`. Set a
   fitting icon, a `shortDescription` of ≤90 chars, `description`, and ≥2 search keywords (synonyms people type).
4. `logic.ts`: pure TypeScript, no React; return `{ output, error }`-style results; never throw for
   user input; empty input → empty output with no error; export defaults and samples.
5. `logic.test.ts`: happy paths, every option, empty/whitespace input, malformed input (assert the
   message), Unicode/emoji, min/max boundaries.
6. `index.tsx`: default export `<Pascal>Tool`, wrapped in `ToolPageShell` with `onReset`; use
   tool-kit components (`SplitPane`, `CodeEditor` for any structured code/config/markup with the
   matching `language` prop and optional `errorLine`, or `CodeTextarea` for plain unstructured text,
   plus `OptionsBar`, `SelectOption`, `ToggleOption`, `CopyButton`, `FileDropzone`); local state;
   derive output with `useMemo` (no `setState` in `useEffect`); labelled inputs; works in both light
   and dark mode and on mobile. Never use a raw monochrome `<textarea>` for JSON, SQL, XML, HTML,
   YAML, TOML, CSV, TypeScript, JavaScript, Markdown, `.env`, or CSS.
7. Extra npm packages: `pnpm --filter @utilix/frontend add <pkg>`, imported only inside the tool folder.
8. Run `pnpm check` from the repo root and confirm `frontend/dist/assets/<slug>-*.js` exists.
9. If this tool is on the backlog, tick it in `docs/agent/06-roadmap-and-tasks.md`.

**Final report:** list the files created, the check results (typecheck / lint / test count / build),
the chunk file name and size, and the self-review checklist from `03-tool-development.md` §7.
