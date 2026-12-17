# Audit method (evidence gathering)

Read this at step 1 of `SKILL.md`. Machine: Windows 11, Docker Desktop, PowerShell plus Git Bash.

## Contents
1. Scope
2. Static checks
3. Using the paths: browser
4. Using the paths: API through the front door
5. Reading the code
6. Claims versus reality
7. Pitfalls seen before

---

## 1. Scope

```bash
git log --oneline -10                    # find the batch commits
git show --stat <commit>                 # what changed
git rev-parse <first-batch-commit>~1     # the base to diff against
git diff --stat <base> HEAD -- . ':!frontend/src/tools'   # anything outside tool folders?
```

Then read:
- the batch's **Files / Tasks / Verify** in `docs/plan.md`;
- every D-entry the batch touches (search `docs/decisions.md` for the batch number and the area);
- the design sections the D-entries point to (`docs/design/README.md` has the table);
- any design doc under `docs/plans/`.

Write down each task as a claim you can test: "a user can do X and Y happens".

## 2. Static checks

| Check | Command | Record |
| --- | --- | --- |
| Quality gate | `pnpm check` | Exit code; test counts per package |
| Eager JS | `node .claude/skills/rhea-batch/scripts/eager-size.mjs --budget 220` (after the build) | The total, compared with the last number in `performance-and-dependencies.md` §1 and `AGENTS.md` §1 |
| A tool's chunk | `ls frontend/dist/assets \| grep <slug>` | Name and size |
| Where a library landed | `grep -l "<distinctive identifier>" frontend/dist/assets/*.js` | Only the tool's chunk or a lazy shared chunk, never `index-*.js` / `vendor-*.js` |
| Tool isolation | `git diff --stat <base> HEAD` | A tool batch changes nothing outside its folders (golden rule 1) |
| Compose | `docker compose -f deploy/docker-compose.yml config --quiet` | Exit code (if `deploy/` changed) |

## 3. Using the paths: browser

Start the app (`pnpm dev`, or the dev compose stack for server tools:
`docker compose -f deploy/docker-compose.dev.yml up --build --watch`, run from a `C:/` path in
Git Bash, `troubleshooting.md` #24b) and drive it with the Playwright MCP tools (or the `/run` skill):

- open `/tools/<slug>` directly and through the dashboard, search (`Ctrl+K`) and the category page;
- the four states (`ui-ux-and-accessibility.md` §2): empty, working, error (malformed input), success;
- light and dark mode; a narrow viewport (about 375 px wide);
- keyboard only: tab order, focus visible, labelled controls (§5 checklist);
- for files: a wrong file type, an empty file, a very large one.

Paste what you saw into the audit as the reproduction: the action, then the result, with an arrow
comment where the result is wrong. Stop the dev server you started when you're done.

## 4. Using the paths: API through the front door

**Behaviour:** through the dev compose stack (Vite proxies `/api` to the backend), never the
backend port directly:

```bash
curl -si http://127.0.0.1:5173/api/v1/health
curl -si -X POST http://127.0.0.1:5173/api/v1/<route> -H 'content-type: application/json' -d '<body>'
```

**Gateway behaviour** (nginx locations, CSP headers, `/sandbox/*` headers, real client IP from
`CF-Connecting-IP`): the dev stack has **no nginx** (`deployment.md` §8, "Run the whole stack
locally"). Check these with the production file (`deploy/docker-compose.yml`, gateway on
`127.0.0.1:2222`) as in `deployment.md` §6, or list them as "not verified, needs the server".

Check each claim and its edge cases: malformed bodies, unknown ids, private-IP and `localhost`
targets (SSRF must be refused), rate limits, the feature flag off, and every problem `code` the
contract lists. Responses must be RFC 9457 `application/problem+json` with a `code` and no internals.

## 5. Reading the code

For each task, follow the user path and note file:line:
- browser tool: `meta.ts` (only the allowed imports) → `index.tsx` → `logic.ts` (+ `logic.test.ts`);
- server tool: the tool's `index.tsx` → `apiFetch` (`frontend/src/lib/api-client`) → `deploy/nginx.conf`
  location → `backend/src/modules/<x>/routes.ts` → service → Prisma / BullMQ → worker;
- contracts: `shared/src/<x>.ts` used on both sides.

Check the behaviour against the **exact words** of the D-entry. Look for:
- `setState` in `useEffect`, or tool data in the global store;
- a heavy import in `meta.ts` or app code;
- a new outbound request that bypasses `infra/net-guard` / the egress proxy;
- an edited Prisma migration that already shipped;
- the theme script changed without the CSP hash;
- silent fallbacks and dead helpers left by a refactor.

## 6. Claims versus reality

- `AGENTS.md` §1: does it describe what **runs**, or only what exists? Are the tool counts and the
  eager JS number current?
- The README catalog: was `pnpm readme:catalog` run after tools changed?
- `docs/plan.md`: is a task ticked whose path you couldn't reach? Was the archive script run?
- Test names: does a test named after a D-entry actually check that rule?

## 7. Pitfalls seen before

- The eager JS budget was passed without anyone noticing (`performance-and-dependencies.md` §1); always measure it.
- State written in several files drifted (the old handoff said 72 tools at 87); trust the code, then fix the record.
- Check `docker ps` before writing anything about Docker being off.
- In Git Bash, heredocs and `node -e` strings collapse backslashes; write helper scripts to a file.
- There's no Python on this machine; use Node for helper scripts.
- In Playwright MCP, files outside the repo are refused. Copy them into the repo temporarily and delete them afterwards.
