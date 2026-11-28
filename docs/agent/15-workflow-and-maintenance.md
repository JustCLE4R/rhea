# 15 — Workflow, Git Conventions & Maintenance

How to set up, change, commit, release and maintain this repo, and how AI agents should operate in it.

---

## 1. Fresh machine setup

| Need | Install |
| --- | --- |
| Node.js **≥ 22** (developed on 24) | nodejs.org or a version manager |
| pnpm **12** | `corepack enable` (bundled with Node ≤ 24) or `npm i -g pnpm` |
| Git | with `core.autocrlf` irrelevant: `.gitattributes` forces LF |
| VS Code (recommended) | Accept the workspace recommendations (`.vscode/extensions.json`: ESLint, Tailwind CSS IntelliSense, Vitest) and "Use Workspace TypeScript Version" |
| Docker (deploy testing only) | Docker Desktop / Engine with Compose v2 |

```bash
git clone <repo> && cd utilix
pnpm install
pnpm dev          # http://localhost:5173
pnpm check        # should be green on a fresh clone
```
Windows notes: commands work in PowerShell and Git Bash. Paths in docs use `/`. If the editor shows
phantom TS errors, see `09` §2.

---

## 2. Everyday loop

1. Read `AGENTS.md` §1 (state) and the task router; open the doc for your task.
2. Make the smallest change that solves the task; follow the relevant recipe (`08`).
3. Run focused tests while iterating (`11` §2), then `pnpm check` before finishing.
4. Update docs affected by the change (`08` §12).
5. Summarise what changed, how it was verified, and anything unverified.

---

## 3. Git conventions

- **Commit messages:** [Conventional Commits](https://www.conventionalcommits.org/) (the existing
  history uses `feat: …`). Format `type(scope): summary` in the imperative, ≤72 chars.
  - Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build` (deps, Vite, Docker), `ci`, `chore`.
  - Scopes: a tool slug (`feat(jwt-decoder): …`), `frontend`, `tool-kit`, `shell`, `registry`,
    `store`, `shared`, `backend`, `deploy`, `docs`, `eslint`.
  - Examples: `feat(hash-generator): add SHA-256/512 text and file hashing`,
    `fix(tool-kit): keep CopyButton disabled for empty values`, `docs: add testing guide`.
- **Granularity:** one logical change per commit. A new tool = one commit containing only its folder
  (plus `06` checkbox / lockfile if a dependency was added).
- **Branches:** `main` is deployable. Use `feat/<slug-or-topic>`, `fix/<topic>`, `docs/<topic>`.
- **Never commit:** `node_modules/`, `dist/`, `coverage/`, `*.tsbuildinfo`, `.env*` (except
  `.env.example`), local editor/agent settings with secrets. `.gitignore` covers these.
- **Lockfile:** commit `pnpm-lock.yaml` with every dependency change; never hand-edit it.
- **AI agents:** don't commit, push, open PRs, or deploy unless the user asks. When asked, follow
  the conventions above and include the attribution trailer the harness specifies.

### Pull request / change checklist
- [ ] `pnpm check` green (paste the summary: test count, chunk sizes for new tools)
- [ ] Only intended files changed (tools: only their folder)
- [ ] Docs updated (`08` §12) and decisions recorded (`10`) if any
- [ ] UI checked in light/dark/mobile; accessibility checklist (`12` §5)
- [ ] Security checklist (`13` §8) for anything handling untrusted input

---

## 4. CI (not set up yet: proposed)

There is no CI yet. When adding it, use one job that mirrors the local gate:
```yaml
# .github/workflows/ci.yml (proposal)
name: ci
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - run: corepack enable
      - run: pnpm install --frozen-lockfile
      - run: pnpm check
      - run: docker build -f frontend/Dockerfile -t tools-gateway .   # validates the image build
```
Record the addition in `10-decisions.md` and tick it in `06`.

---

## 5. Releases & deployment

- There is no versioning or changelog: `main` is what runs. Package versions stay `0.0.0` (private).
- Deploy = on the server: `git pull && docker compose -f deploy/docker-compose.yml up -d --build`
  (procedures, verification and rollback: `05` §5–6).
- Config-only changes to `deploy/nginx.conf` need only a container restart.
- Optional: tag deployed commits (`git tag deploy-YYYY-MM-DD`) to make rollbacks easy.

---

## 6. Maintenance cadence

| When | Task |
| --- | --- |
| Every change | `pnpm check`; docs in sync |
| After adding a library or shell feature | Bundle check against budgets (`14` §2–3) |
| Monthly | `pnpm outdated` + `pnpm audit`; upgrade minors in one `build(deps)` change |
| On major releases of core libs | Dedicated upgrade change (`14` §6), update `02` §1 and `10` D19 |
| When a gotcha bites | Add it to `09-troubleshooting.md` |
| When the user settles a question | Add or supersede an entry in `10-decisions.md` |
| Each phase milestone | Update `AGENTS.md` §1 and `06` checkboxes |

---

## 7. Operating guide for AI agents

- **Ask before structural decisions** the docs don't settle (repo layout, new top-level folders,
  new state libraries, changing a decision in `10`). Proceed without asking on conventional,
  reversible details, and mention them in your summary.
- **Respect the decision log.** If a request conflicts with `10-decisions.md`, point that out and
  confirm before reversing it.
- **Keep diffs minimal and scoped.** Don't reformat unrelated files or "improve" generated
  `components/ui/` code.
- **Temporary files** (experiments, planted lint violations, demo tools) go outside the repo or are
  deleted before finishing. Run `ls frontend/src/tools` to confirm no `demo-test`/`zz-*` folders remain.
- **Report honestly:** say what you verified (commands + results) and what you couldn't (e.g. Docker
  not running). Never claim a check passed without running it.
- **When the user corrects you,** fix the code **and** the docs, and record the preference in
  `10-decisions.md` if it's a lasting one.
- **Prefer file-editing tools over shell heredocs** for files containing backslashes or regex (`09` §25).
