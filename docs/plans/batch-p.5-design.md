# Batch P.5 design — Continuous deployment through a self-hosted runner

> **Status:** written by Claude Code on 2026-12-17 from the owner's answers (D41). The building agent builds Group A; **the owner** does Group B on the server, from the commands Group A writes into [`deployment.md`](../design/deployment.md).
> **Blocked until:** Batch 4.5 (the stack has run once by hand and passed [`deployment.md`](../design/deployment.md) §6) and Batch P.4 (CI is no longer flaky, or deploys get skipped at random).
> **Related:** [D41](../decisions.md), D13 (nginx config mounted, not baked), D26, [`deployment.md`](../design/deployment.md) §4–§6, [`workflow.md`](../design/workflow.md) §4–§5.

---

## 1. What the owner gets

Push to `main`. When CI passes, the server deploys that commit by itself within a few minutes, checks that the site works, and puts the last good commit back if it doesn't. The deploy shows up in GitHub (Actions → deploy, and the `production` environment). A failed deploy or rollback turns the run red, and GitHub's own failed-workflow email says so. A manual run of the deploy workflow redeploys `main` or rolls back to an earlier `main` commit.

## 2. How it fits together

```text
push to main ──► ci.yml (GitHub-hosted, unchanged checks) ──success──►
deploy.yml  on: workflow_run [ci, completed, main]  +  workflow_dispatch (input: sha)
   runs-on: [self-hosted, rhea-deploy]   environment: production   concurrency: deploy-production (queue, no cancel)
   │
   ▼  home server, user rhea-deploy, runner as a systemd service
runner-guard.sh (job-started hook, root-owned, outside the repo) ── refuses any job that is not deploy.yml@main
   │
   ▼
/opt/rhea (git clone; holds the untracked backend/.env and deploy/.env)
   deploy/deploy.sh <sha>
     fetch → check sha is on origin/main → checkout --detach sha
     → docker compose up -d --build → wait healthy → post-deploy checks
     → pass: record last-good, prune dangling images
     → fail: checkout last-good, up -d --build, checks again, exit 1
```

Images are built on the server, as today (`up --build`, Docker's layer cache keeps rebuilds short); there is no registry. The deploy directory is a fixed clone, not the runner's `_work` checkout, because `backend/.env` and `deploy/.env` live there and the mounted `deploy/nginx.conf` (D13) must match the images.

## 3. Guards (why a fork PR can't reach the runner)

A personal-account repo can't restrict a runner to chosen workflows (runner groups are an organisation feature), so the guards are layered:

| # | Guard | Where | Stops |
| --- | --- | --- | --- |
| 1 | Only `deploy.yml` uses the `rhea-deploy` label; no `pull_request` / `pull_request_target` job anywhere runs on `self-hosted` | `.github/workflows/` | Our own workflows sending PR code to the runner |
| 2 | `deploy.yml` job condition: `workflow_run.conclusion == 'success'`, `workflow_run.event == 'push'`, `workflow_run.head_branch == 'main'`, `workflow_run.head_repository.full_name == github.repository`; or `workflow_dispatch` | `deploy.yml` | Deploying a failed run, a PR run or a fork's branch |
| 3 | **Job-started hook** (`ACTIONS_RUNNER_HOOK_JOB_STARTED`) exits non-zero unless `GITHUB_REPOSITORY` is `JustCLE4R/rhea`, `GITHUB_REF` is `refs/heads/main`, `GITHUB_EVENT_NAME` is `workflow_run` or `workflow_dispatch`, and `GITHUB_WORKFLOW_REF` is `JustCLE4R/rhea/.github/workflows/deploy.yml@refs/heads/main`. Installed as a root-owned, read-only copy outside `/opt/rhea` | Server | **Any** other job, including a fork PR workflow that names the label (enforced on the machine, whatever a workflow file says) |
| 4 | Repo setting: Actions → fork pull request workflows → **require approval for all outside collaborators**; the owner never approves a fork run without reading it | GitHub settings | Fork workflows starting at all without the owner |
| 5 | `production` environment with a deployment branch rule: `main` only | GitHub settings | Deploy jobs from any other ref |
| 6 | `deploy.yml` uses **no third-party actions** (shell steps only, no `actions/checkout`) and `permissions: {}`; no secrets are stored in GitHub for deploying | `deploy.yml` | A compromised action running on the server; leaked tokens |
| 7 | `deploy.sh` deploys only a commit that `git merge-base --is-ancestor <sha> origin/main` accepts, and refuses a dirty tracked tree in `/opt/rhea` | `deploy/deploy.sh` | A dispatch input pointing at an unmerged commit; overwriting hand edits on the server |

The building agent checks the hook's variable names against the current GitHub runner docs and says in the report which ones it relied on. **Accepted risk (D41):** `rhea-deploy` is in the `docker` group, which is root-equivalent on the host; the guards above are what keep untrusted code off it.

## 4. `deploy/deploy.sh <sha>`

What must be true (the agent owns the shell):
1. **Inputs:** a full commit sha (validated as 40 hex chars). The compose profiles come from `/opt/rhea/deploy/.env` (`COMPOSE_PROFILES=worker` when the server runs the worker), so the script never hard-codes them.
2. **State outside the repo:** the last good sha lives in `/var/lib/rhea-deploy/last-good` (configurable by an env var for tests), never in the git tree.
3. **Deploy:** fetch, ancestor check, `git checkout --detach <sha>`, `docker compose -f deploy/docker-compose.yml up -d --build`.
4. **Wait:** `tools-gateway` and `tools-backend` report `(healthy)` within a time limit (start with 180 s), and `tools-migrate` exited 0.
5. **Post-deploy checks** against `http://127.0.0.1:2222`, each with a short timeout:
   - `/healthz` → 200;
   - `/` → 200 with a `Content-Security-Policy` header;
   - `/api/v1/health` → 200, `"status":"ok"`;
   - `/tools/json-formatter` → the SPA's `index.html`;
   - `/assets/does-not-exist.js` → 404;
   - an `/ocr/` file → its own CSP with `'wasm-unsafe-eval'` (D36).
6. **Pass:** write the sha to `last-good`, `docker image prune -f` (dangling images only), exit 0.
7. **Fail:** print which check failed and the last lines of the failing container's log; check out `last-good`, `up -d --build`, run the checks again; exit 1 either way. With no `last-good` yet, exit 1 and leave the stack as it is. A rollback does **not** undo migrations (D41).
8. **Hygiene:** `set -euo pipefail`; never prints `.env` contents or runs `set -x` around them; one lock (`flock`) so a manual run and an automatic one can't overlap even outside Actions; `--dry-run` prints the steps without touching git or Docker.
9. Passes `shellcheck`.

## 5. `deploy.yml`

- **Triggers:** `workflow_run` (`workflows: [ci]`, `types: [completed]`, `branches: [main]`) and `workflow_dispatch` with an optional `sha` input (empty = the head of `main`).
- **Job:** guard 2's condition; `runs-on: [self-hosted, rhea-deploy]`; `environment: production`; `concurrency: { group: deploy-production, cancel-in-progress: false }`; `permissions: {}`; `timeout-minutes` around 30 (the worker image is the slow build).
- **Steps** (shell only): `cd /opt/rhea`, `git fetch origin main`, resolve the sha (`workflow_run.head_sha`, or the input, or `origin/main`), run `deploy/deploy.sh` **from the target commit** (`git show <sha>:deploy/deploy.sh`, or after checkout; the agent picks and says why), and write a short job summary (deployed sha, rolled back or not, check results).

## 6. CI hardening (same batch, `ci.yml`)

- `permissions: contents: read` at the top.
- `concurrency`: cancel superseded runs for pull requests; never cancel a `main` run (each green `main` run triggers a deploy).
- pnpm store cache (`actions/setup-node` `cache: pnpm`, or the pnpm action) and the Docker build cache (`docker/build-push-action` with the `gha` cache, or `docker buildx` with `--cache-from/--cache-to type=gha`).
- Pin every action to a full commit sha with the version in a comment.
- `shellcheck deploy/*.sh` (preinstalled on `ubuntu-latest`), and `actionlint` on the workflows (pinned; the agent picks how to run it).
- The step names stay meaningful: the deploy workflow keys on the workflow name `ci`, so don't rename it.

Not in this batch: the eager JS budget in CI (waits for Batch P.1, it fails at 228.8 kB today), a registry, staging, blue/green, backups (D41 point 4), Dependabot.

## 7. Group A — repo files (the building agent)

- **Files:** `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` (new), `deploy/deploy.sh` (new), `deploy/runner-guard.sh` (new, the source of the server copy), `docs/design/deployment.md` (a new §10 "Continuous deployment": architecture, the Group B setup commands, how to roll back by hand, how to pause deploys, what a red deploy run means), `docs/design/workflow.md` §4–§5, `docs/design/backend-and-database.md` (the backward-compatible migration rule, D41).
- **Verify:**
  - `actionlint` and `shellcheck` clean; `pnpm check` green.
  - `deploy.sh --dry-run <sha>` output for a good sha, an unmerged sha and a malformed one.
  - On Docker Desktop (Git Bash, see `troubleshooting.md` #24b) with a scratch clone and a temp state dir: a real deploy of the current `main` passes the checks; then a deliberately broken commit on a local branch (for example the backend health route returning 500), deployed with the ancestor check pointed at that local branch for the test, rolls back to the good sha and exits 1. If Docker isn't available, say so; don't claim it.
  - `runner-guard.sh` run with each refused set of variables exits non-zero, and with the allowed set exits 0 (a table of the cases in the report).

## 8. Group B — server setup (the owner, from `deployment.md` §10)

1. Create the user `rhea-deploy` (in the `docker` group), clone the repo to `/opt/rhea` owned by it, move the running stack there (or point the runner at the existing clone), and put `backend/.env` and `deploy/.env` in place.
2. Install the runner (Linux x64) as `rhea-deploy`, labels `rhea-deploy`, as a systemd service; set `ACTIONS_RUNNER_HOOK_JOB_STARTED=/etc/rhea/runner-guard.sh` in the runner's `.env`; install the guard as root, mode `0755`, owned by root.
3. GitHub settings: the `production` environment with the `main`-only rule; fork PR workflows require approval for all outside collaborators.
4. First run: dispatch `deploy` by hand on the current `main`; then push a docs-only commit and watch it deploy by itself.
5. Report: the run links, the job summary, `docker compose ps`, and the result of a fork-style test (a workflow run from another branch naming the label is refused by the guard).

## 9. Questions left for the owner

None. If the owner wants a pause switch beyond "disable the deploy workflow in GitHub", say so before Group A is built.
