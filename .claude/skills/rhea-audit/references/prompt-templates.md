# Prompt templates for the other agent

Fill in the `<…>` parts and delete lines that don't apply. Hand each prompt to the owner in one fenced block (four backticks, so code fences inside it survive), after one line naming the audience. Keep the section order. The owner recognises it, and so does the agent.

## Contents
1. Review prompt (step 3: confirm only)
2. Fix prompt (step 5: small, clear findings)
3. One-tool build prompt (step 5: one new browser tool)
4. Build prompt (step 5: one group of a design you wrote)

---

## 1. Review prompt (confirm only)

````markdown
Review the audit `docs/audits/<date>-<topic>.md` and write your review to `docs/audits/<date>-<topic>.review.md`. **Do not change code, tests or any other doc in this task.**

## Read first
- `AGENTS.md` and `.agents/skills/rhea-batch/SKILL.md` (the "Reviewing a batch someone else marked done" section).
- `docs/decisions.md`: <D-entries the audit touches>.
- <design sections, e.g. `docs/design/tools.md` §7>.
- `docs/plan.md` <batch>.
- The audit.

## Owner decisions (treat as settled)
1. <Finding N is decided: … (D-NN).> Confirm the current behaviour only.

## What to do
For every finding in the audit (1–<n>):
- Reproduce it or prove it wrong against `HEAD`. Use code reading with file:line, a test run, a browser check (`/tools/<slug>`, light/dark, narrow viewport) or a `curl` through the dev stack.
- Give a verdict:
  - **MISS** (should work now and doesn't);
  - **INTENTIONAL** (cite the doc or D-entry);
  - **UNDER DEVELOPMENT** (belongs to a named unchecked batch);
  - **INCORRECT FINDING**.
- Give a confidence and say what would change your verdict.

Specific checks:
- **F<n>:** <the exact repro: page, actions, what to look for>.
- **F<n>:** run `node .agents/skills/rhea-batch/scripts/eager-size.mjs --budget 220` after `pnpm build` and report the total.
- **New issues:** list any MISS the audit missed as N1, N2, …

## Deliverable
`docs/audits/<date>-<topic>.review.md`, containing:
1. A header with the commit you reviewed against.
2. A verdict table: # | Finding | Verdict | Confidence | Evidence (file:line / doc §) | Notes.
3. New findings (N1…), if any.
4. The real output of the commands you ran.
5. Open questions for the owner, if any.

## Rules
- Follow the `AGENTS.md` golden rules.
- Don't commit. Don't edit `docs/notes.md`.

Finish by replying with:
- the verdict count per class;
- any finding you disagree with, and why;
- open questions.
````

---

## 2. Fix prompt (small, clear findings)

Before sending: record the owner's decisions as D-entries and update the plan or design docs yourself.

````markdown
You reviewed `docs/audits/<date>-<topic>.md` and wrote `docs/audits/<date>-<topic>.review.md`. The owner accepts your review. Now fix the confirmed findings.

## Read first
`AGENTS.md`, `.agents/skills/rhea-batch/SKILL.md`, <the domain skill: rhea-tool-builder / rhea-backend-dev / rhea-deploy-ops>, <D-entries>, <design sections>, both audit files.

## Owner decisions (treat as settled)
1. <decision> (D-NN).
2. <finding X stays as is (INTENTIONAL)>.

## Fixes
- **F<n>: <title>.** <What must be true afterwards. Where the rule lives, if it must be in one place. Never edit a shipped Prisma migration; add a new one.>
- **F<n>: …**
- Leave: <findings not to fix in this task, and why>.

## Tests (through the front door)
- <one line per fix: a `logic.test.ts` case, an integration test through the real router, or a `buildApp` + `inject` test for each problem `code`>.

## Verify
`pnpm check`; the eager JS total (`eager-size.mjs --budget 220`) if `frontend/` changed; the browser path <page, actions> in light and dark mode at a narrow width; `curl` <routes> through the dev stack for server fixes.

## Output
Append a "Fixes" section to `docs/audits/<date>-<topic>.review.md` with:
- for each finding: fixed (with the commit hash, if you may commit), or not fixed and why;
- the real verification output;
- anything new you found, listed, not fixed.

<Commit: "Don't commit." / "Commit locally: `fix(<scopes>): <summary> (<topic> audit)`. Don't push.">

## Rules
- **Don't edit any doc** except the `.review.md`: not `docs/plan.md`, `AGENTS.md`, `docs/decisions.md`, `docs/design/*`, the audit or `docs/notes.md`. If one needs changing, say so in the `.review.md`.
- Don't revert changes you didn't make.
- Never weaken or skip a test to get green.

Finish by replying with:
- what was fixed, with commits;
- what was left;
- open questions.
````

---

## 3. One-tool build prompt (one new browser tool)

From the old `docs/prompts/ADD-NEW-TOOL.md` (D34). Before sending, put the tool in `docs/plan.md` as a batch, or under the batch it belongs to (`rhea-plan`).

````markdown
Build one browser tool: <Name>. Follow `.agents/skills/rhea-batch/SKILL.md` and `.agents/skills/rhea-tool-builder/SKILL.md`. Don't start anything else.

## Read first
`AGENTS.md`, `docs/design/tools.md`, `docs/design/recipes.md` §1, and `docs/design/ui-ux-and-accessibility.md` (pick the archetype skeleton) before writing code. If the tool handles untrusted HTML, files, regexes, or crypto, also read `docs/design/security-and-privacy.md`. Use `frontend/src/tools/developer/json-formatter/` (text transform), `developer/base64-codec` (modes), or `generators/password-generator` (non-text UI) as the reference implementation closest to this tool. `docs/plan.md` <batch>.

## Tool to build
- **Name:** <e.g. JWT Decoder>
- **Slug:** <e.g. jwt-decoder>  (kebab-case; becomes `/tools/<slug>`; never renamed later)
- **Category:** <developer | productivity | generators | image | pdf | media | network | ai>
- **Execution mode:** <browser>
- **Features:**
  - <Feature 1>
  - <Feature 2>
- **Allowed extra npm packages (optional):** <none / `jwt-decode`>

## Owner decisions (treat as settled)
1. <…> (D-NN).

## Steps
1. Scaffold: `pnpm create-tool <slug> --name "<Name>" --category <category>`.
2. Edit ONLY files inside `frontend/src/tools/<category>/<slug>/`. Do not touch the router, sidebar, dashboard, search, registry, or other tools.
3. `meta.ts`: imports only `react` (lazy), one `lucide-react` icon, `type ToolDefinition`. Set a fitting icon, a `shortDescription` of ≤90 chars, `description`, and ≥2 search keywords (synonyms people type).
4. `logic.ts`: pure TypeScript, no React; return `{ output, error }`-style results; never throw for user input; empty input → empty output with no error; export defaults and samples.
5. `logic.test.ts`: happy paths, every option, empty/whitespace input, malformed input (assert the message), Unicode/emoji, min/max boundaries.
6. `index.tsx`: default export `<Pascal>Tool`, wrapped in `ToolPageShell` with `onReset`; use tool-kit components (`SplitPane`, `CodeEditor` for any structured code/config/markup with the matching `language` prop and optional `errorLine`, or `CodeTextarea` for plain unstructured text, plus `OptionsBar`, `SelectOption`, `ToggleOption`, `CopyButton`, `FileDropzone`); local state; derive output with `useMemo` (no `setState` in `useEffect`); labelled inputs; works in both light and dark mode and on mobile. Never use a raw monochrome `<textarea>` for JSON, SQL, XML, HTML, YAML, TOML, CSV, TypeScript, JavaScript, Markdown, `.env`, or CSS.
7. Extra npm packages: `pnpm --filter @rhea/frontend add <pkg>`, imported only inside the tool folder.

## Verify (real output)
- `pnpm check` from the repo root; `frontend/dist/assets/<slug>-*.js` exists.
- Eager JS: `node .agents/skills/rhea-batch/scripts/eager-size.mjs --budget 220` (expect about +0.3 kB for the meta).
- Open `/tools/<slug>`: empty, working, error and success states; light and dark mode; a narrow viewport.

## Record
- `pnpm readme:catalog`; tick the tool in `docs/plan.md`; update `AGENTS.md` §1 counts.
- <Commit: "Don't commit." / "One commit, `feat(tools): add <slug>`. Never push.">

Finish with the `rhea-batch` report: the files created, the check results (typecheck / lint / test count / build), the chunk file name and size, the eager JS total, and the self-review checklist from `docs/design/tools.md` §7.
````

---

## 4. Build prompt (one group of a design you wrote)

Use this for large or risky work **after you have written** `docs/plans/<batch>-design.md`, the owner has answered its questions, and you have recorded the D-entries and the batch in `docs/plan.md`. Never ask the agent to write the design: designing and planning are your job, building is the agent's.

````markdown
Build Batch <x.y> Group <A>: <what a user gets>. Follow the rhea-batch skill and <the domain skill>. Don't start the next group.

## Read first
`AGENTS.md`, the rhea-batch skill, `docs/plans/<batch>-design.md` (accepted; §<sections> and Group <A>), `docs/plan.md` Batch <x.y>, `docs/decisions.md` (<D-entries>).

## Owner decisions (treat as settled)
1. <…>

## What must be true afterwards
1. <outcome on the real user path, not the code to write>

## Tests
- <logic tests incl. malformed input; integration test through the real router; `buildApp` + `inject` tests for every problem `code`; worker tests where a job runs>

## Verify (real output)
- `pnpm check`; eager JS total if `frontend/` changed; tool chunks.
- Browser: <pages, actions>, light/dark, narrow viewport. API: `curl` <routes> through the dev stack (`/api` on 5173); gateway-only checks (CSP, body size, real IP) with the production compose file or listed as "needs the server".
- The feature flag off: the route answers with the documented problem `code`.

## Record
- Tick only what is done and run the archive script; Builder's Calls → D-entries from D<nn>; `AGENTS.md` §1 says what users can reach.
- <Commit: "Don't commit." / "One commit per group, Conventional Commits. Never push.">

Finish with the rhea-batch report.
````
