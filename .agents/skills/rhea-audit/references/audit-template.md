# Audit file template

Save as `docs/audits/<YYYY-MM-DD>-<topic>.md`. Write in plain English for the owner and the other agent. Keep each finding short: what goes wrong, how to see it, why, what must be true after the fix.

```markdown
# Audit: <what was audited, in plain words>

> Reviewed <date> against `<commit>` (<what it is>) [and `<commit>` (…)], using the review steps in `.claude/skills/rhea-batch/SKILL.md`. Classifications: **MISS** (should work now and doesn't), **INTENTIONAL** (a D-entry says so), **UNDER DEVELOPMENT** (belongs to a named unchecked batch), **PRE-EXISTING** (older than this work).

## Verdict

<2–4 sentences. What works, then whether it is done. Name the findings that must be fixed before the next batch.>

## How it was checked

| Check | Result |
| --- | --- |
| `pnpm check` | <exit, test counts> |
| Eager JS (`eager-size.mjs --budget 220`) | <total kB, change since the last batch> |
| Tool chunks | <slug-hash.js size> |
| Browser (`/tools/<slug>`, light/dark, 375 px) | <which findings it confirmed> |
| API through the front door (`curl` on the dev stack; gateway checks on the production compose file) | <which findings it confirmed> |
| Code read | <areas> |

## Findings

### 1. MISS: <the problem in user terms>
<What the D-entry or design says, and what the code does instead, with file:line.>

Reproduced:
```
<action or curl>   → <result>
<action or curl>   → <result>      ← should be …
```

**Fix:** <what must be true afterwards, not the code.>

### N. INTENTIONAL, with a question: <…>
<What the D-entry says, why it fights another doc.>
**Question for the owner:** <yes/no question>? Recommended: <answer>.

### N. PRE-EXISTING: <…>
<Where it was first raised; that this work didn't make it worse.>

## What was verified as correct
- **<area>:** <one line of evidence>

## Suggested next step
<One follow-up, sized: which findings, what test would prove it. Note which questions the owner must answer first.>
```
