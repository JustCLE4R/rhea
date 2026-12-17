---
name: rhea-batch
description: How to build, finish, verify and report a batch from docs/plan.md in the Rhea repo (tools.yudistira.dev; pnpm monorepo with a React tool platform, Fastify API and BullMQ worker). Use this whenever you implement or continue anything from docs/plan.md, including when the owner just says "next", "next batch", "continue", "lanjut", "build batch 4.6", "fix this finding", or asks for a tool, shell, backend or deploy change that belongs to a batch, even if no batch number is mentioned. Also use it before reporting any Rhea work as done, and when reviewing whether a ticked batch was really finished. For the how-to of one tool, also load rhea-tool-builder; for backend or deploy work, rhea-backend-dev or rhea-deploy-ops.
---

> Claude Code mirror of `.agents/skills/rhea-batch/SKILL.md` (shared with Cursor/Codex/Gemini/Antigravity). When you change one, apply the same change to the other.

# Building a Rhea batch

Rhea is built batch by batch from `docs/plan.md`. The owner reviews each batch, answers a few
numbered questions, and says "next". This skill is the workflow that keeps each batch honest.

`AGENTS.md` holds the rules (golden rules, repo map, task router), and the domain skills hold the
how-to (`rhea-tool-builder`, `rhea-backend-dev`, `rhea-deploy-ops`). This skill doesn't repeat
them; it tells you how to apply them so a batch is truly done. When they disagree,
`docs/decisions.md` and `docs/design/` win, then `AGENTS.md`, then this skill.

## The lesson this skill exists for

Every check was green while two things quietly went wrong:
- **The eager JS budget passed 220 kB** (222.8 kB at commit `0551b27`, 227.6 kB after the
  2026-12-02 batch; `docs/design/performance-and-dependencies.md` §1). No batch measured it, so
  nobody saw it cross the line.
- **The records drifted from the code.** The old handoff file said 72 tools when 87 existed, and the
  old roadmap still asked to "commit the current working tree" long after the repo had history.

So in Rhea, **done means two things**:
1. A user can reach it through the real path (the *user path*, below). A tested function nothing
   calls is not a feature.
2. What the batch claims is **measured and written down as it runs**, not as it was meant to be.

The user path:
- **Browser tools:** `/tools/<slug>` → `ToolHostPage` → lazy `index.tsx` → `logic.ts`.
- **Server tools:** also `apiFetch` → nginx `/api/` → Fastify route → service → Prisma / BullMQ (→ worker).
- **Shell changes:** the route or shortcut that opens them (dashboard, `/category/<cat>`, `Ctrl+K`, settings).

## Workflow

### 1. Orient before touching code

- **Find the batch** in `docs/plan.md`: its Files, Tasks and Verify lines and any *blocked until*
  note. If the owner said "next", ask which batch: the plan lists open batches, but the order is
  the owner's call (Status line). If it's blocked, stop and say what blocks it.
- **Read** `AGENTS.md`, the design files the task router and the batch point to
  (`docs/design/README.md` has the table), every `docs/decisions.md` entry that touches the area,
  and `docs/plans/<batch>-design.md` if there is one. Re-read them; don't work from memory or from
  this skill.
- **Check `git status` and `git log -5`.** Other agents (Claude Code, Antigravity) work in this repo
  too, sometimes at the same time. Uncommitted changes you didn't make belong to someone else:
  don't revert, reformat or commit them. If they overlap your files, stop and ask.
- **Note the starting commit** (`git rev-parse HEAD`) for the report and the audit.

### 2. Ask only what the docs don't settle, all at once

Collect real decisions into one numbered list before building: design gaps, conflicts between
docs, a new npm package (`docs/design/performance-and-dependencies.md` §5), anything a user would
notice that the docs don't specify. The owner answers tersely ("1a 2b 3 yes"), so make each
question answerable that way: state the options and your recommendation.

Don't ask what the docs already answer. Small, reversible implementation choices are yours: make
them and list them as **Builder's Calls** in the report. Record every owner answer and every
Builder's Call that changes behaviour as a new D-entry in `docs/decisions.md` (next number,
Context / Decision / Rationale).

### 3. Build it the Rhea way

These are the places past work drifted or nearly did. Each has a reason:

- **One folder per tool.** If the batch seems to need an edit outside the tool's folder, the tool
  contract is being broken; stop and ask (golden rule 1). Scaffold with `pnpm create-tool`.
- **`meta.ts` is paid for on every page.** Every meta and its icon is in the eager bundle, so even a
  correct meta costs about 0.3 kB. Nothing else goes there (golden rule 2).
- **Code splitting:** never add a broad `codeSplitting` group (D6); a library a tool needs is
  imported only inside that tool's folder.
- **Server tools:** contract in `@rhea/shared` first; RFC 9457 errors with a `code`; the shared
  `@fastify/rate-limit`; outbound requests only through `infra/net-guard` and the egress proxy
  (SSRF); a feature flag that is **off by default**; Cloudflare Access noted for the server batch.
- **Schema changes** go in a new Prisma migration. Never edit one that has shipped.
- **The inline theme script** in `frontend/index.html` is pinned by a CSP hash in
  `deploy/nginx.conf`; change one, update the other (`rhea-deploy-ops`).
- **React Compiler lint rules** are errors: derive with `useMemo`, never `setState` in `useEffect`.

### 4. Prove it's reachable

Before verifying, show that each task is wired:

1. **Name the user path** for every task. If you can't name it, the task isn't wired.
2. **Test through the front door,** not only `logic.ts`:
   - a tool: the registry integrity test passes, and its `logic.test.ts` covers empty and malformed input;
   - a shell or tool-kit change: an integration test through the real router (`docs/design/testing.md` §7);
   - a backend route: a `buildApp` + `inject` test for the success path and each problem `code`.
3. **Use it once for real:** open the page in `pnpm dev`, or in the dev compose stack for server
   tools (`docker compose -f deploy/docker-compose.dev.yml up --build --watch`), with the
   Playwright MCP tools or the `/run` skill. Check light and dark mode and a narrow viewport, and
   the empty, working, error and success states (`docs/design/ui-ux-and-accessibility.md` §2).

### 5. Verify honestly

- `pnpm check` (typecheck + lint + test + build), with zero warnings.
- **Eager JS, every batch that touches `frontend/`:** after the build, run
  `node .claude/skills/rhea-batch/scripts/eager-size.mjs --budget 220` and put the total in the
  report, with the change since the last batch. If it's over budget, say so; don't call it noise.
- **A new tool's own chunk exists:** `ls frontend/dist/assets | grep <slug>`.
- **Deploy files changed:** `docker compose -f deploy/docker-compose.yml config --quiet`.

**Check the environment before describing it.** If Docker or a check can't run, the batch isn't
done: list it under "Not verified" with the command, the error and what the owner should do.
Never skip, disable or weaken a test to get green.

### 6. Update the record

- Tick only the tasks that are actually done in `docs/plan.md`; tick the batch when all are, with
  its commit hash if there is one.
- **Keep `plan.md` short:** after ticking, run
  `node .claude/skills/rhea-plan/scripts/archive-done.mjs` and update the plan's Status line.
- Update `AGENTS.md` §1 to describe **what runs**: tool counts, the eager JS total, what's off by default.
- Add D-entries for decisions made during the batch (step 2).
- Added or removed a tool: `pnpm readme:catalog`. Changed a public API: `docs/design/codebase-reference.md`.
  Other docs: `docs/design/recipes.md` §12 says which.
- Commit only when the owner asked for it in this task, with a Conventional Commit message naming the
  batch, e.g. `feat(backend): chunked uploads with magic-byte checks (batch 4.6)`. Never push.
  Never commit `.env` or secrets.
- Don't edit `docs/notes.md`, and don't touch sibling projects.

### 7. Report, then stop

Stop after the batch and report, so the owner can review before the next one. Don't start the
next batch until the owner says so. Keep it short and evidence-based:

```markdown
## Batch X.Y: <name> — done | not done

**What a user can do now:** 2–5 bullets, in user terms (pages, actions, results).

**User path:** each task → its path (`/tools/<slug>` → … → `logic.ts`, or → `/api/v1/…` → service → DB).

**Verification:** real output lines
- pnpm check: …
- eager JS: <total> kB (was <previous> kB; budget 220 kB)
- tool chunks: <slug>-<hash>.js <size>
- browser check: <pages, light/dark, narrow viewport, states seen>
- Not verified: <check> — <command> — <error> — <what the owner should do>   (omit if none)

**Builder's Calls:** decisions you made, each recorded as D-NN.

**Questions for you:** numbered, each with options and your recommendation (omit if none).

**Commits:** <hash> <message> (or "not committed, as asked")
```

If the batch isn't finished, say "not done" in the title and list what remains. A report that says
done must be true without the owner having to check.

## Reviewing a batch someone else marked done

Use the same lens: for each task, find the user path and the test that drives it; measure the
eager JS yourself; compare `AGENTS.md` §1 and the plan's ticks with what actually runs. Classify
each gap as **MISS** (should work now and doesn't), **INTENTIONAL** (a design doc or D-entry says
so; cite it), **UNDER DEVELOPMENT** (belongs to a named unchecked batch), **PRE-EXISTING** (older
than the work under review) or **INCORRECT FINDING**. Writing the audit itself is `rhea-audit`.
