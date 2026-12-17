---
name: rhea-plan
description: How to manage docs/plan.md in the Rhea repo, the batch-by-batch build plan. Covers adding a new batch (after an owner decision, an audit, or a backlog item the owner picked), the Files / Tasks / Verify format, numbering and where new batches go, moving an item from "Later" into a batch, ticking a finished batch, keeping plan.md short by archiving finished batches to docs/plans/done-batches.md with the bundled script, and keeping the Status line, decisions and AGENTS.md in step. Use this whenever you add, edit, tick, reorder, split, archive or slim down a batch, when the owner says "add a batch", "put it in the plan", "plan this", "plan.md is too long", "archive the done batches", "what's next", or after a rhea-audit or rhea-batch step that changes the plan, even if plan.md isn't named.
---

> Claude Code mirror of `.agents/skills/rhea-plan/SKILL.md` (shared with Cursor/Codex/Gemini/Antigravity). When you change one, apply the same change to the other.

# Managing the Rhea plan

`docs/plan.md` is read by every agent at the start of every batch, so it has two jobs:
- be the spec for the batch being built;
- stay short enough that agents reach that spec fast.

The old roadmap (`docs/agent/06-roadmap-and-tasks.md`, until 2026-12-17, D34) mixed finished
checklists, open follow-ups and a backlog in one list, and kept a "commit the working tree" to-do
long after it was moot. The rules below keep the plan lean without losing anything.

## Layout

```
docs/plan.md
  header           Status line, source of truth, tracking + retention rule, goal, architecture, stack
  §1 Global constraints · §2 Review focus · §3 Package map
  §4 Phased batch plan
     ### Phase N: …              "Done when:" line
       - [x] one line per finished batch, with a "details" link   ← archived
       - [x] the most recent finished batch, in full                ← retention: 1
       - [ ] open batches, in full
     ### Platform follow-ups (any phase)      batches P.1, P.2, …
  ## Later (planned, not scheduled)   the owner's backlog; build only when asked
  §5 Archive                          pointer to docs/plans/
docs/plans/done-batches.md     full text of archived batches, by section
docs/plans/<batch>-design.md   detailed designs for risky batches (written by Claude Code)
```

## Who does what

| Task | Who |
| --- | --- |
| Add or change a batch, reorder, move an item out of "Later", change the Status line | **Claude Code** (owner decisions and designs are ours; see `rhea-audit`) |
| Tick tasks and the batch when it's really done, then run the archive script | **The building agent** (`rhea-batch` step 6) |
| Check the ticks and the archive step in the next audit; run the script if it was missed | **Claude Code** |

## Adding a batch

1. **Decide first, then plan.** Record the owner's decision as a D-entry in `docs/decisions.md` and
   update the design docs. The batch then points to those docs (`D33`, `deployment.md` §9) instead
   of restating the rules.
2. **Only plan what the owner asked for.** Items under "Later" stay there until the owner picks
   one ("build only when asked"). Don't invent tasks, sizes or an order the owner hasn't given;
   propose them as questions instead.
3. **Number and place it:**
   - work in a phase goes at the end of that phase as the next number (`4.8`, `4.9`, … `4.10`);
   - work that belongs to no phase (budgets, lint tests, shell patterns) goes under
     "Platform follow-ups" as `P.<n>`;
   - a fix that must land before an existing open batch gets a point number (`4.6.5`) and a
     *blocked until* note on the batch it blocks;
   - risky work (new tables, uploads, a new worker, anything security-sensitive) gets a design doc
     first: `docs/plans/batch-<x.y>-design.md`, and the batch says *(needs the design doc before building)*.
4. **Use the format every batch uses:**

```markdown
- [ ] **Batch X.Y — <what the owner or a user gets, in plain words> (<doc § refs>, <D-entries>)** *(<size, ordering or blocking note>)*
  - **Files:** `frontend/src/tools/<category>/<slug>/`, `backend/src/modules/<x>/`, `shared/src/<x>.ts`, `deploy/…`, tests, docs.
  - **Tasks:**
    - **<Area> (<D-ref>):** <what must be true afterwards, not the code>.
  - **Verify:**
    - **User path:** <open /tools/<slug> (pnpm dev, or the dev compose stack for server tools), do X, see Y; light and dark; narrow viewport; the empty / error / success states>.
    - **Tests:** <what a logic, integration or `inject` test must prove, including the malformed and edge cases>.
    - Eager JS total from `eager-size.mjs` (budget 220 kB) if `frontend/` changes; the tool's own chunk exists; `pnpm check` green.
```

   - **Tasks say what must be true**, so the agent owns the how.
   - **Verify names the user path:** the page and actions, then the expected result. A batch whose
     Verify can be met by unit tests alone isn't done by Rhea standards (`rhea-batch`).
   - **Server work** names the feature flag (off by default), the rate limit, the SSRF path and
     Cloudflare Access, and puts anything only the owner can do on the server in its own batch,
     marked *(the owner runs this on the server)*.
   - **One batch, one theme.** Keep it to something an agent can finish and report on in one go.
     Split it if the Tasks list passes about 10 bullets.
5. **Keep the header true:** update the **Status** line whenever the open batches or their order change.

## Ticking and archiving

When a batch is really done (verified on the real user path):
1. Tick its tasks and the batch line (`- [x]`), with the commit hash if there is one.
2. Run the archive script:
   ```bash
   node .claude/skills/rhea-plan/scripts/archive-done.mjs --dry-run   # shows what would move
   node .claude/skills/rhea-plan/scripts/archive-done.mjs
   ```
   It moves every finished batch except the most recent one into `docs/plans/done-batches.md`,
   under its section, as `### Batch X.Y` followed by its original lines (relative links are fixed
   for the new folder). In `plan.md` it leaves the title line with
   ` · [details](plans/done-batches.md#batch-xy)`. It's safe to re-run: archived batches are skipped.
   It checks that every line of the old `plan.md` still exists somewhere, and restores both files
   if not. `--root <dir>` runs it on a copy, for testing.
3. Update the **Status** line.

**Never edit archived text.** If a finished batch turns out wrong, record the correction in a
D-entry or a new batch. The archive is history, like a shipped migration.

## Keeping it short

- **Budget:** aim for `plan.md` under about 250 lines. If it grows past that, look for:
  - finished batches the script hasn't archived yet;
  - rules restated in a batch that already live in a D-entry or design doc (link them instead);
  - long Verify lists that belong in a test.
- **Don't duplicate:** §1 summarises the golden rules from `AGENTS.md` §2 and §3 the package
  list. When those change, update the summary or cut it down to a link.
- **Not here:** current state (that's `AGENTS.md` §1), parked problems (`docs/known-issues.md`),
  dependency versions (`package.json`), decisions (`docs/decisions.md`).

## After changing the plan

- If the change affects what an agent will build next, say so in your reply to the owner, and
  adjust any prompt you already handed over.
- If the owner allows commits, commit plan changes separately from code (docs-only commit). If an
  agent has uncommitted code in the tree, commit only the doc files.
