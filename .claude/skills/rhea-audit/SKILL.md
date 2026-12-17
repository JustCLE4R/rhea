---
name: rhea-audit
description: How to audit Rhea work and hand it to another agent (Antigravity) in the Rhea repo. Covers writing an audit of a batch, commit, tool or feature into docs/audits/, writing the prompt that makes the other agent confirm the audit and produce a .review.md, and writing the follow-up prompt (fix, build one tool, or build one group of a design) after the owner accepts the review. Use this whenever the owner says "audit batch 4.x", "audit this", "check what the agent did", "is this really done?", "make a prompt", "make a prompt to confirm this audit", "review prompt", "make the fix prompt", "prompt for the other agent", or pastes an agent's .review.md or report and asks what next, even if the word "audit" isn't used. Not for building a batch yourself (that's rhea-batch).
---

> Claude Code mirror of `.agents/skills/rhea-audit/SKILL.md` (shared with Cursor/Codex/Gemini/Antigravity). When you change one, apply the same change to the other.

# Auditing Rhea work

In this repo the work is split three ways (D34), and the split is the point of this skill:

| Who | Does | Writes |
| --- | --- | --- |
| **Claude Code (you)** | Audits, decisions, designs, prompts, every doc edit | `docs/audits/<date>-<topic>.md`, `docs/plan.md`, `docs/plans/*-design.md`, `docs/decisions.md`, `docs/known-issues.md`, `docs/design/*`, `AGENTS.md` |
| **The other agent** (Antigravity) | Confirms audits, builds batches, changes code | Code, tests, `docs/audits/<date>-<topic>.review.md`; when building a batch, also the record `rhea-batch` step 6 asks for (plan ticks + archive script, `AGENTS.md` §1, D-entries for its own Builder's Calls, `pnpm readme:catalog`) |
| **The owner** | Answers questions, accepts reviews, says "go" | Short answers ("1a 2b") |

The owner's standing rule (2026-12-17): **"your job is planner, not to code."** Your work is the
Markdown files; don't touch code unless the owner makes an exception for one task. The other
agent's doc edits are limited:
- **When it builds a batch,** it keeps the record as `rhea-batch` step 6 says. Check all of it in
  your next audit (does `AGENTS.md` §1 claim more than what runs? was the archive step done? is the
  eager JS number real?), and run `node .claude/skills/rhea-plan/scripts/archive-done.mjs` yourself
  if it was missed. Adding or changing batches follows `rhea-plan`.
- **In audit work** (review and fix prompts), it writes only its `.review.md`.
- **Owner decisions, design wording and new plan batches are yours.** Write them before handing over a prompt.

Read `AGENTS.md` and the `rhea-batch` skill first. The audit uses that skill's idea of "done":
**a user can reach it through the real path** (`/tools/<slug>` → `ToolHostPage` → lazy `index.tsx`
→ `logic.ts`; for server tools → `apiFetch` → nginx `/api/` → Fastify route → service → Prisma /
BullMQ). Tests going green isn't enough.

## The cycle

```
1. You audit         → docs/audits/<date>-<topic>.md         (you write it)
2. Owner answers     → any decision questions; you record D-entries
3. Review prompt     → you hand it over right away; other agent confirms, writes <topic>.review.md (no code)
4. Owner accepts     → "nice", "accepted", pastes the review
5. Follow-up prompt  → other agent fixes or builds; you do the doc edits first
6. Next audit        → audit the fix commit the same way
```

Work out where the owner is in the cycle from what they say. Don't redo earlier steps. A request
for a **build prompt** with no audit before it (a new tool, a new batch) starts at step 5.

## Step 1: write the audit

**File name:** `docs/audits/<YYYY-MM-DD>-<topic>.md`, for example `2026-12-20-batch-4.6.md`.
- Never use a `review` suffix or the word "review" in the name: `<topic>.review.md` is the other agent's answer.
- Check `ls docs/audits/` first, and only reference audit files that exist there.

**Gather evidence before writing a word.** Read [references/audit-method.md](references/audit-method.md) for the full procedure. In short:
1. **Scope:** find the commits (`git log`), the batch's Files / Tasks / Verify in `docs/plan.md`, and every D-entry it touches.
2. **Run the checks:** `pnpm check`, the eager JS measurement, the tool chunks, Compose validation if `deploy/` changed.
3. **Use the paths:** open every user-facing claim in the browser (Playwright MCP, or the `/run` skill), and `curl` every API claim through the dev compose stack (`/api` on port 5173; gateway-only behaviour such as CSP needs the production compose file). A screenshot or a response beats a code reading.
4. **Read the code** for each task: is the path wired? Does the behaviour match the D-entry wording exactly?
5. **Compare** `AGENTS.md` §1, the README catalog and the plan's ticks with what actually runs.
6. **Clean up:** stop what you started, delete scratch files.

**Classify each finding:**
- **MISS:** should work now and doesn't.
- **INTENTIONAL:** a D-entry or design doc says so; cite it. Add "with a question" if it fights another doc.
- **UNDER DEVELOPMENT:** belongs to a named unchecked batch.
- **PRE-EXISTING:** older than the work under audit; cite where it was first raised.

Use the structure in [references/audit-template.md](references/audit-template.md): a verdict up
front; a "How it was checked" table with real results; numbered findings, each with what goes
wrong, a reproduction, a cause with file:line, and a fix direction; "What was verified as
correct"; a suggested next step. The fix direction says *what* must be true, not the code to write.

**Report to the owner:** the verdict; the findings as a short numbered list in plain terms; the
checks you ran; decision questions, each with options and your recommendation, answerable tersely.

Don't change code. Don't write the agent prompt yet: the owner answers the questions first. If the
audit has no questions, end the report by handing over the review prompt (step 3) straight away.

## Step 2: record owner answers

When the owner answers ("2a"):
- Write a D-entry in `docs/decisions.md` (next number, Context / Decision / Rationale, `(date, owner decision)`, and what it amends).
- Update the finding in the audit file: "Owner answer: … Recorded as D-NN."
- "Fix later" → a row in `docs/known-issues.md`.

**Then hand over the review prompt (step 3) in the same reply, without being asked.**

## Step 3: the review prompt (confirm only)

The other agent only checks the audit and writes `docs/audits/<topic>.review.md`. **No fixes, no
code, no doc edits** in this step. Use the review template in
[references/prompt-templates.md](references/prompt-templates.md), in the house style: one opening
paragraph saying what to do and what not to touch; then **Read first**, **Owner decisions (treat as
settled)**, **What to do**, **Deliverable**, **Rules**, and "Finish by replying with".

Hand the prompt over in one fenced block (four backticks), after one line like
`Written for: the coding agent (Antigravity) that will review the Batch 4.6 audit.` Then say you'll
write the step 5 prompt once the owner has read the review.

## Step 4: read the review

Read `docs/audits/<topic>.review.md`. Where it disagrees with you:
- **INCORRECT FINDING:** check it yourself. If the agent is right, say so plainly and update the audit.
- New findings (N1…) and open questions go to the owner as decisions, with your recommendation.

## Step 5: the follow-up prompt

Pick the shape from the size of the work:
- **Fix prompt:** small, clear findings (a few files, no schema change). The agent fixes, tests
  through the front door, verifies, and appends results to its `.review.md`.
- **One-tool build prompt:** a single new browser tool the owner asked for.
- **Design first, then build prompts:** large or risky work (new tables, uploads, a new worker
  queue, anything security-sensitive). **You write the design** in `docs/plans/<batch>-design.md`
  (read the code to cite file:line), ask the owner its open questions, record the answers as
  D-entries, then hand over one build prompt per group. **Never ask the agent to write a design or a plan.**

**Before handing it over, do the doc edits yourself:** add or adjust the batch in `docs/plan.md`
(`rhea-plan`), add D-entries, fix design-doc wording. The prompt then points at those docs as
settled, and says "don't edit any doc except `<topic>.review.md`" (for a build prompt: plus the
build record `rhea-batch` step 6 asks for).

All templates are in [references/prompt-templates.md](references/prompt-templates.md).

## Writing well for the other agent

- Make the prompt self-contained: it starts cold. Give the file paths, commits, D-entry numbers and
  exact commands. Give the repro steps for each finding, so the agent checks the claim instead of trusting it.
- Say what must be true, not how to code it. The agent owns the implementation.
- Require evidence: real command output, the eager JS total, the chunk name, a browser check in
  light and dark mode and at a narrow width, `curl` output through the dev stack for server work (gateway-only checks on the production compose file).
- Say whether it may commit (the owner's rule: no commits unless asked). If it may, Conventional Commits, never push.
- Keep it short. If a section doesn't change what the agent does, cut it.

## Owner style notes

- The owner writes tersely and sometimes in Indonesian ("lanjut", "semua"). Answer in English unless they switch.
- Don't ask questions the docs already answer. Ask real decisions in one numbered list, with a recommendation.
- When you get the workflow wrong (the file name, mixing steps), own it in one line, fix it, and give the corrected output in full.
