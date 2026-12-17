# Workflow, Git Conventions & Maintenance

> **Related:** [recipes.md](recipes.md) · [testing.md](testing.md) · [deployment.md](deployment.md). Index: [README.md](README.md).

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
git clone <repo> && cd rhea
pnpm install
pnpm dev          # http://localhost:5173
pnpm check        # should be green on a fresh clone
```
Windows notes: commands work in PowerShell and Git Bash. Paths in docs use `/`. If the editor shows
phantom TS errors, see `troubleshooting.md` §2.

---

## 2. Everyday loop

1. Read `AGENTS.md` §1 (state) and the task router; open the doc for your task.
2. Make the smallest change that solves the task; follow the relevant recipe (`recipes.md`).
3. Run focused tests while iterating (`testing.md` §2), then `pnpm check` before finishing.
4. Update docs affected by the change (`recipes.md` §12).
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
  (plus `docs/plan.md` checkbox / lockfile if a dependency was added).
- **Branches:** `main` is deployable. Use `feat/<slug-or-topic>`, `fix/<topic>`, `docs/<topic>`.
- **Never commit:** `node_modules/`, `dist/`, `coverage/`, `*.tsbuildinfo`, `.env*` (except
  `.env.example`), local editor/agent settings with secrets. `.gitignore` covers these.
- **Lockfile:** commit `pnpm-lock.yaml` with every dependency change; never hand-edit it.
- **AI agents:** don't commit, push, open PRs, or deploy unless the user asks. When asked, follow
  the conventions above and include the attribution trailer the harness specifies.

### Pull request / change checklist
- [ ] `pnpm check` green (paste the summary: test count, chunk sizes for new tools)
- [ ] Only intended files changed (tools: only their folder)
- [ ] Docs updated (`recipes.md` §12) and decisions recorded (`docs/decisions.md`) if any
- [ ] UI checked in light/dark/mobile; accessibility checklist (`ui-ux-and-accessibility.md` §5)
- [ ] Security checklist (`security-and-privacy.md` §8) for anything handling untrusted input

---

## 4. CI (`.github/workflows/ci.yml`)

GitHub Actions runs `.github/workflows/ci.yml` (the workflow is named `ci`; `deploy.yml` keys on that name, so never rename it)
on pushes to `main` and all pull requests, mirroring the local quality gate and validating all deployment artifacts.
Job `check`:
1. `corepack enable`, then `setup-node` (Node 24, pnpm store cached), then `pnpm install --frozen-lockfile`
2. `pnpm check` (`typecheck` + `lint` + `test` + `build` across `shared`, `backend`, `frontend`)
3. `docker compose -f deploy/docker-compose.yml config --quiet` (default + `--profile worker`)
4. Builds `frontend/Dockerfile` (`tools-gateway`) and `backend/Dockerfile` targets `runner` (`tools-backend`), `worker` (`tools-worker`) and `migrate` (`tools-migrate`) with `docker/build-push-action` and the GitHub Actions layer cache (one cache scope per image)
5. Smoke-checks the worker image: `yt-dlp --version`, `deno --version`, `ffmpeg -version`

Job `lint-scripts-and-workflows`: `shellcheck deploy/*.sh` and `actionlint` (pinned release, checked against its sha256; the custom runner label is declared in `.github/actionlint.yaml`).

Hardening: `permissions: contents: read`; every action is pinned to a full commit sha with its version in a comment (bump them deliberately, never to a floating tag);
a superseded **pull-request** run is cancelled, while a run on `main` is never cancelled (each green `main` run triggers a deploy). Not in CI yet: the eager JS budget (it fails at 228.8 kB until Batch P.1).

---

## 5. Releases & deployment

- There is no versioning or changelog: `main` is what runs. Package versions stay `0.0.0` (private).
- **Deploy is automatic once the server is set up (D41, Batch P.5):** a green `ci` run on `main` triggers `.github/workflows/deploy.yml`,
  which runs `deploy/deploy.sh <sha>` on the self-hosted runner: build, wait for healthy, post-deploy checks, automatic rollback to the last good commit.
  Merging to `main` therefore **is** deploying, so a red CI or a failing check is the only gate. Setup, manual rollback, pausing and
  reading a red deploy run: `deployment.md` §10. Until the server is set up (Group B), deploy by hand: `git pull && docker compose -f deploy/docker-compose.yml up -d --build` (`deployment.md` §5–6).
- Migrations must stay backward-compatible with the previous release (`backend-and-database.md` §2 rule 4): a rollback does not undo them.
- Config-only changes to `deploy/nginx.conf` need only a container restart.
- Optional: tag deployed commits (`git tag deploy-YYYY-MM-DD`) to make rollbacks easy.

---

## 6. Maintenance cadence

| When | Task |
| --- | --- |
| Every change | `pnpm check`; docs in sync |
| After adding a library or shell feature | Bundle check against budgets (`performance-and-dependencies.md` §2–3) |
| Monthly | `pnpm outdated` + `pnpm audit`; upgrade minors in one `build(deps)` change |
| **At least monthly, even with no code change** | **Rebuild the screenshot browser image** (`docker compose -f deploy/docker-compose.yml --profile worker build --pull browser && … up -d browser`): it runs untrusted pages, and Debian's `chromium` security fixes arrive only on a rebuild (Batch 4.9, D55/D56). Every deploy rebuilds it too. Re-run `deploy/check-browser-isolation.sh` afterwards. Bump the pinned `PLAYWRIGHT_CORE_VERSION` (`backend/Dockerfile`, with the `playwright-core` devDependency) when `chromium --version` moves far ahead of it |
| On major releases of core libs | Dedicated upgrade change (`performance-and-dependencies.md` §6), update `frontend.md` §1 and D19 |
| When a gotcha bites | Add it to `troubleshooting.md` |
| When the user settles a question | Add or supersede an entry in `docs/decisions.md` |
| Each phase milestone | Update `AGENTS.md` §1 and `docs/plan.md` checkboxes |

---

## 7. Operating guide for AI agents

- **Who does what** (D34): Claude Code plans, audits and writes the docs; the building agent writes
  code and tests and keeps the record of the batch it built; the owner answers and says "next". The
  workflows are the skills `rhea-batch` (build, verify, report a batch), `rhea-plan` (manage
  `docs/plan.md`) and `rhea-audit` (audit and hand over prompts).

- **Ask before structural decisions** the docs don't settle (repo layout, new top-level folders,
  new state libraries, changing a decision in `docs/decisions.md`). Proceed without asking on conventional,
  reversible details, and mention them in your summary.
- **Respect the decision log.** If a request conflicts with `docs/decisions.md`, point that out and
  confirm before reversing it.
- **Keep diffs minimal and scoped.** Don't reformat unrelated files or "improve" generated
  `components/ui/` code.
- **Temporary files** (experiments, planted lint violations, demo tools) go outside the repo or are
  deleted before finishing. Run `ls frontend/src/tools` to confirm no `demo-test`/`zz-*` folders remain.
- **Report honestly:** say what you verified (commands + results) and what you couldn't (e.g. Docker
  not running). Never claim a check passed without running it.
- **When the user corrects you,** fix the code **and** the docs, and record the preference in
  `docs/decisions.md` if it's a lasting one.
- **Prefer file-editing tools over shell heredocs** for files containing backslashes or regex (`troubleshooting.md` §25).
