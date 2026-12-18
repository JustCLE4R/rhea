# deploy/

Quick commands for running Rhea with Docker. The full reference (networks, checks, first-time setup, Cloudflare) is in [`docs/design/deployment.md`](../docs/design/deployment.md).

Run every command from the repo root (`c:\Project\rhea` on the PC, the clone on the server).

## Local development (hot reload)

Needs Docker Desktop running (`docker info` prints a version). Then open http://localhost:5173.

**Git Bash / MSYS2 UCRT64.** Wrap each command in `(cd "$(pwd -W)" && …)`. From a `/c/...` path the image build fails with `--allow=fs.read=...` ([troubleshooting #24b](../docs/design/troubleshooting.md)).

```bash
# Start everything, with hot reload (Ctrl+C stops it)
(cd "$(pwd -W)" && docker compose -f deploy/docker-compose.dev.yml --profile worker up --build --watch)

# The same, with short-link screenshots on
(cd "$(pwd -W)" && URL_SHORTENER_SCREENSHOTS_ENABLED=true docker compose -f deploy/docker-compose.dev.yml --profile worker up --build --watch)

# Already running without hot reload? Start only the watcher
(cd "$(pwd -W)" && docker compose -f deploy/docker-compose.dev.yml --profile worker watch)

# Stop (add -v to also wipe the dev MySQL and downloads)
(cd "$(pwd -W)" && docker compose -f deploy/docker-compose.dev.yml --profile worker down)
```

**PowerShell:**

```powershell
$env:URL_SHORTENER_SCREENSHOTS_ENABLED = "true"   # optional: screenshots on
docker compose -f deploy/docker-compose.dev.yml --profile worker up --build --watch
```

**What hot reload covers:**

| You change | What happens |
|---|---|
| `frontend/`, `shared/src/` | Vite updates the page |
| `backend/src/` | the API and the worker restart |
| `backend/prisma/` | the backend restarts and applies migrations |
| `package.json`, `pnpm-lock.yaml` | that image rebuilds by itself (a minute or two) |
| `deploy/*.yml`, the browser agent | nothing: stop and run `up --build --watch` again |

**Good to know:**
- Without `--profile worker`, the worker and the screenshot browser don't start. Redis, MySQL, the backend and the frontend always do.
- The dev stack has **no nginx**, so CSP and gateway headers aren't applied. To test those, use the production file below on your PC.
- Docker Desktop stuck on "Starting…": quit it from the tray, run `wsl --shutdown`, then start it again.

## Server (production)

```bash
cd /www/wwwroot/rhea
git status                                                            # must be clean
git pull
docker compose -f deploy/docker-compose.yml --profile worker up -d --build
docker compose -f deploy/docker-compose.yml --profile worker ps      # backend + gateway (healthy)
docker compose -f deploy/docker-compose.yml logs migrate             # "successfully applied" / "No pending migrations"
```

| Task | Command |
|---|---|
| Logs | `docker compose -f deploy/docker-compose.yml logs -f backend` (or `tools-gateway`, `worker`, `browser`) |
| Only `nginx.conf` changed | `docker compose -f deploy/docker-compose.yml restart tools-gateway` |
| Check the screenshot browser's isolation | `sleep 30; sh deploy/check-browser-isolation.sh` (every line must PASS) |
| Ports exposed on the host | `ss -tlnp \| grep -E '2222\|3000'`: only `0.0.0.0:2222` |
| Roll back | `git checkout <sha>` then the `up -d --build` above; `git switch main` to return |

**Secrets** live in two git-ignored files:
- `backend/.env`: the database and the feature flags (see `backend/.env.example`);
- `deploy/.env`: `SCREENSHOT_BROWSER_SECRET`, and optionally `COMPOSE_PROFILES=worker` so you can drop `--profile worker`.

Never commit either file.

Pushing to `main` doesn't deploy anything yet. Automatic deploys start once the self-hosted runner is set up ([deployment.md §10](../docs/design/deployment.md)).

## Files here

| File | What it is |
|---|---|
| `docker-compose.yml` | Production stack: gateway (`0.0.0.0:2222`), backend, migrate; `--profile worker` adds redis, worker, browser |
| `docker-compose.dev.yml` | Local hot-reload stack (Vite on `127.0.0.1:5173`, a throwaway MySQL) |
| `dev.Dockerfile` | Images for the dev stack |
| `nginx.conf` | The gateway: SPA, `/api/` and `/s/` proxy, CSP and cache headers |
| `browser-seccomp.json` | Syscall filter for the screenshot browser container |
| `check-browser-isolation.sh` | Proves the screenshot browser can reach only the egress proxy |
| `deploy.sh`, `runner-guard.sh` | Continuous deployment with rollback (used by `.github/workflows/deploy.yml`) |
