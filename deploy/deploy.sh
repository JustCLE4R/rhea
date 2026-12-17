#!/usr/bin/env bash
# Deploy one commit of Rhea on the server, check it, and roll back to the last good commit if it fails.
# Continuous deployment, D41: docs/plans/batch-p.5-design.md §4 and docs/design/deployment.md §10.
#
#   deploy/deploy.sh [--dry-run] <40-hex commit sha>
#
# Exit 0: the commit is deployed and every check passed (it is now the "last good" commit).
# Exit 1: refused, or the deploy failed. After a failed deploy the previous good commit is put back
#         (when there is one). A rollback does NOT undo database migrations (D41): every migration
#         must stay compatible with the release before it (backend-and-database.md).
#
# Environment (the defaults are the production layout; tests override them):
#   RHEA_DIR             git clone that holds the stack and the untracked backend/.env, deploy/.env  (/opt/rhea)
#   RHEA_STATE_DIR       last-good sha and the lock file; never inside the git tree                (/var/lib/rhea-deploy)
#   RHEA_MAIN_REF        the ref a deployed commit must be an ancestor of                          (origin/main)
#   RHEA_BASE_URL        where the gateway answers on the host                                    (http://127.0.0.1:2222)
#   RHEA_HEALTH_TIMEOUT  seconds to wait for the containers to be healthy                         (180)
#   COMPOSE_PROFILES     comes from deploy/.env (e.g. worker); never hard-coded here
#   GITHUB_STEP_SUMMARY  when set (GitHub Actions), a Markdown report is appended to it
#
# This script never prints the contents of any .env file and never runs `set -x`.
set -euo pipefail

RHEA_DIR="${RHEA_DIR:-/opt/rhea}"
RHEA_STATE_DIR="${RHEA_STATE_DIR:-/var/lib/rhea-deploy}"
RHEA_MAIN_REF="${RHEA_MAIN_REF:-origin/main}"
RHEA_BASE_URL="${RHEA_BASE_URL:-http://127.0.0.1:2222}"
RHEA_HEALTH_TIMEOUT="${RHEA_HEALTH_TIMEOUT:-180}"
COMPOSE_FILE="deploy/docker-compose.yml"
GATEWAY_SERVICE="tools-gateway"

DRY_RUN=0
SHA=""

log() { printf '[deploy %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() {
  log "ERROR: $*"
  summary "**Refused:** $*"
  exit 1
}
summary() { printf '%s\n' "$*" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"; }

usage() {
  echo "usage: deploy.sh [--dry-run] <40-hex commit sha>" >&2
  exit 2
}

# Run a mutating command, or only print it in --dry-run mode.
act() {
  if ((DRY_RUN)); then
    log "[dry-run] would run: $*"
  else
    "$@"
  fi
}

compose() { docker compose -f "$COMPOSE_FILE" "$@"; }

# ---------------------------------------------------------------------------------------------
# Arguments
# ---------------------------------------------------------------------------------------------
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help) usage ;;
    -*) echo "unknown option: $arg" >&2; usage ;;
    *)
      [[ -z "$SHA" ]] || usage
      SHA="$arg"
      ;;
  esac
done
[[ -n "$SHA" ]] || usage
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die "'$SHA' is not a full 40-character lowercase hex commit sha"
[[ "$RHEA_HEALTH_TIMEOUT" =~ ^[0-9]+$ ]] || die "RHEA_HEALTH_TIMEOUT must be a number of seconds"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cd "$RHEA_DIR" || die "deploy directory $RHEA_DIR does not exist"
git rev-parse --git-dir >/dev/null 2>&1 || die "$RHEA_DIR is not a git clone"

LAST_GOOD_FILE="$RHEA_STATE_DIR/last-good"
LAST_GOOD=""
if [[ -f "$LAST_GOOD_FILE" ]]; then
  LAST_GOOD="$(tr -d '[:space:]' <"$LAST_GOOD_FILE")"
  [[ "$LAST_GOOD" =~ ^[0-9a-f]{40}$ ]] || LAST_GOOD=""
fi
LAST_GOOD_SHORT="${LAST_GOOD:0:12}"

# ---------------------------------------------------------------------------------------------
# One deploy at a time, even outside GitHub Actions
# ---------------------------------------------------------------------------------------------
if ((DRY_RUN)); then
  log "[dry-run] would take the lock $RHEA_STATE_DIR/deploy.lock (flock, no waiting)"
else
  mkdir -p "$RHEA_STATE_DIR"
  command -v flock >/dev/null 2>&1 || die "flock is not installed (util-linux); it keeps two deploys from overlapping"
  exec 9>"$RHEA_STATE_DIR/deploy.lock"
  flock -n 9 || die "another deploy is running (lock $RHEA_STATE_DIR/deploy.lock)"
fi

# ---------------------------------------------------------------------------------------------
# Refuse anything that is not an untouched commit of main
# ---------------------------------------------------------------------------------------------
if [[ "$RHEA_MAIN_REF" == "origin/main" ]]; then
  act git fetch --quiet origin main
fi
git rev-parse --verify --quiet "$RHEA_MAIN_REF^{commit}" >/dev/null || die "ref $RHEA_MAIN_REF does not exist (fetch failed?)"
git cat-file -e "$SHA^{commit}" 2>/dev/null || die "commit $SHA is not in $RHEA_DIR (not fetched, or it does not exist)"
git merge-base --is-ancestor "$SHA" "$RHEA_MAIN_REF" || die "commit $SHA is not on $RHEA_MAIN_REF; refusing to deploy it"
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  die "tracked files in $RHEA_DIR are modified; refusing to overwrite hand edits (git status shows them)"
fi

SHORT="${SHA:0:12}"
log "target $SHORT (on $RHEA_MAIN_REF), last good: ${LAST_GOOD_SHORT:-none}"

# ---------------------------------------------------------------------------------------------
# Waiting and checking
# ---------------------------------------------------------------------------------------------
FAIL_REASON=""
FAIL_SERVICES=()
CHECK_NAMES=()
CHECK_RESULTS=()

# Every service of the active profiles must be healthy (or running without a healthcheck),
# and one-shot services (migrate) must have exited 0.
wait_healthy() {
  local deadline=$((SECONDS + RHEA_HEALTH_TIMEOUT))
  local services=() pending=() svc cid state code health
  mapfile -t services < <(compose config --services)
  while :; do
    pending=()
    for svc in "${services[@]}"; do
      cid="$(compose ps -a -q "$svc" | sed -n 1p)"
      if [[ -z "$cid" ]]; then
        pending+=("$svc (no container)")
        continue
      fi
      state="$(docker inspect -f '{{.State.Status}}' "$cid")"
      code="$(docker inspect -f '{{.State.ExitCode}}' "$cid")"
      health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid")"
      case "$state:$health" in
        exited:*)
          if [[ "$code" != "0" ]]; then
            FAIL_REASON="$svc exited with code $code"
            FAIL_SERVICES=("$svc")
            return 1
          fi
          ;;
        running:healthy | running:) ;;
        *:unhealthy)
          FAIL_REASON="$svc is unhealthy"
          FAIL_SERVICES=("$svc")
          return 1
          ;;
        *) pending+=("$svc ($state${health:+/$health})") ;;
      esac
    done
    if ((${#pending[@]} == 0)); then
      log "all services are healthy: ${services[*]}"
      return 0
    fi
    if ((SECONDS >= deadline)); then
      FAIL_REASON="timed out after ${RHEA_HEALTH_TIMEOUT}s waiting for: ${pending[*]}"
      FAIL_SERVICES=("$GATEWAY_SERVICE" backend)
      return 1
    fi
    sleep 3
  done
}

record() {
  CHECK_NAMES+=("$1")
  CHECK_RESULTS+=("$2")
  log "check $1: $2"
}

# GET a URL: sets HTTP_CODE, and leaves the body in $TMP/body and the headers in $TMP/headers.
http_get() {
  : >"$TMP/headers"
  : >"$TMP/body"
  HTTP_CODE="$(curl -sS -o "$TMP/body" -D "$TMP/headers" --max-time 10 -w '%{http_code}' "$1" 2>/dev/null)" || HTTP_CODE="000"
}

header_count() { (grep -ic "^$1:" "$TMP/headers" || true) | sed -n 1p; }

# After http_get on a found hashed file: exactly one Cache-Control, and it is the immutable one (Batch 4.4.6).
check_one_immutable() {
  local name="$1" cc count
  cc="$(header_value cache-control)"
  count="$(header_count cache-control)"
  if [[ "$count" == "1" && "$cc" == *immutable* ]]; then
    record "$name: one immutable Cache-Control" "ok"
    return 0
  fi
  record "$name: one immutable Cache-Control" "FAIL ($count header(s): ${cc:-none})"
  return 1
}

# After http_get on a missing hashed file: a plain 404 that is explicitly not cacheable (Batch 4.4.6).
check_missing_not_cached() {
  local name="$1" cc
  cc="$(header_value cache-control)"
  if [[ "$HTTP_CODE" == "404" && "$cc" == *no-store* ]]; then
    record "$name: 404 is not cacheable" "ok"
    return 0
  fi
  record "$name: 404 is not cacheable" "FAIL (HTTP $HTTP_CODE, ${cc:-no Cache-Control}; want 404 + no-store)"
  return 1
}

header_value() { (grep -i "^$1:" "$TMP/headers" || true) | sed -n 1p | tr -d '\r'; }

# Runs every check (no early exit, so the report is complete). Returns 1 if any failed.
run_checks() {
  local failed=0 csp ocr_id mjs_name ctype
  CHECK_NAMES=()
  CHECK_RESULTS=()

  http_get "$RHEA_BASE_URL/healthz"
  if [[ "$HTTP_CODE" == "200" ]]; then record "gateway /healthz" "ok"; else record "gateway /healthz" "FAIL (HTTP $HTTP_CODE, want 200)"; failed=1; fi

  http_get "$RHEA_BASE_URL/"
  cp "$TMP/body" "$TMP/index.html"
  csp="$(header_value content-security-policy)"
  if [[ "$HTTP_CODE" != "200" ]]; then
    record "app / (200 + CSP)" "FAIL (HTTP $HTTP_CODE, want 200)"
    failed=1
  elif [[ -z "$csp" ]]; then
    record "app / (200 + CSP)" "FAIL (no Content-Security-Policy header)"
    failed=1
  else
    record "app / (200 + CSP)" "ok"
  fi

  # D36: WebAssembly is allowed for /ocr/ only, never for the app.
  if [[ -n "$csp" && "$csp" == *"wasm-unsafe-eval"* ]]; then
    record "app CSP has no wasm-unsafe-eval" "FAIL (the app policy allows WebAssembly)"
    failed=1
  elif [[ -n "$csp" ]]; then
    record "app CSP has no wasm-unsafe-eval" "ok"
  fi

  http_get "$RHEA_BASE_URL/api/v1/health"
  if [[ "$HTTP_CODE" == "200" ]] && grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' "$TMP/body"; then
    record "api /api/v1/health" "ok"
  else
    record "api /api/v1/health" "FAIL (HTTP $HTTP_CODE, want 200 with \"status\":\"ok\")"
    failed=1
  fi

  http_get "$RHEA_BASE_URL/tools/json-formatter"
  if [[ "$HTTP_CODE" == "200" ]] && [[ -s "$TMP/index.html" ]] && cmp -s "$TMP/body" "$TMP/index.html"; then
    record "SPA fallback /tools/json-formatter" "ok"
  else
    record "SPA fallback /tools/json-formatter" "FAIL (HTTP $HTTP_CODE, want index.html)"
    failed=1
  fi

  http_get "$RHEA_BASE_URL/assets/does-not-exist.js"
  if [[ "$HTTP_CODE" == "404" ]]; then record "missing asset is a 404" "ok"; else record "missing asset is a 404" "FAIL (HTTP $HTTP_CODE, want 404)"; failed=1; fi
  check_missing_not_cached "/assets/ missing file" || failed=1

  # The pdf.js module worker must be served as JavaScript (Batch 4.4.5): the stock nginx mime.types has no `mjs`,
  # and `nosniff` makes the browser refuse an octet-stream module, which broke every PDF tool and OCR of PDFs.
  mjs_name="$(compose exec -T "$GATEWAY_SERVICE" sh -c 'ls /usr/share/nginx/html/assets' 2>/dev/null | grep -E '^pdf\.worker\.min-[A-Za-z0-9_-]+\.mjs$' | sed -n 1p | tr -d '\r\n' || true)"
  if [[ -z "$mjs_name" ]]; then
    record "pdf.js worker (.mjs) is JavaScript" "FAIL (no pdf.worker.min-*.mjs in the gateway image)"
    failed=1
  else
    http_get "$RHEA_BASE_URL/assets/$mjs_name"
    ctype="$(header_value content-type)"
    if [[ "$HTTP_CODE" == "200" && "$ctype" == *javascript* ]]; then
      record "pdf.js worker (.mjs) is JavaScript" "ok"
    else
      record "pdf.js worker (.mjs) is JavaScript" "FAIL (HTTP $HTTP_CODE, ${ctype:-no Content-Type})"
      failed=1
    fi
    check_one_immutable "/assets/ real file" || failed=1
  fi

  # An /ocr/ file must carry its own CSP with 'wasm-unsafe-eval' (D36). The directory name is a hash of
  # the package versions, so ask the gateway image which one it holds (`sh -c`: Git Bash rewrites a bare /path argument).
  ocr_id="$(compose exec -T "$GATEWAY_SERVICE" sh -c 'ls /usr/share/nginx/html/ocr' 2>/dev/null | sed -n 1p | tr -d '\r\n' || true)"
  if [[ ! "$ocr_id" =~ ^[0-9a-f]{10}$ ]]; then
    record "/ocr/ CSP" "FAIL (no /ocr/<id>/ folder in the gateway image)"
    failed=1
  else
    http_get "$RHEA_BASE_URL/ocr/$ocr_id/worker.min.js"
    csp="$(header_value content-security-policy)"
    if [[ "$HTTP_CODE" == "200" && "$csp" == *"'wasm-unsafe-eval'"* ]]; then
      record "/ocr/ CSP" "ok"
    else
      record "/ocr/ CSP" "FAIL (HTTP $HTTP_CODE, CSP: ${csp:-none})"
      failed=1
    fi
    check_one_immutable "/ocr/ real file" || failed=1
    http_get "$RHEA_BASE_URL/ocr/$ocr_id/does-not-exist.js"
    check_missing_not_cached "/ocr/ missing file" || failed=1
  fi

  return "$failed"
}

show_failure() {
  local svc
  log "FAILED: $FAIL_REASON"
  for svc in "${FAIL_SERVICES[@]}"; do
    log "last log lines of $svc:"
    compose logs --no-color --tail 30 "$svc" 2>&1 | sed 's/^/    /' || true
  done
}

# Check out a commit, build, start, wait, check. Returns 0 only when everything passed.
deploy_commit() {
  local sha="$1"
  FAIL_REASON=""
  FAIL_SERVICES=()
  log "checking out ${sha:0:12}"
  act git checkout --detach --quiet "$sha" || { FAIL_REASON="git checkout failed"; return 1; }
  log "building and starting the stack (docker compose up -d --build)"
  act compose up -d --build || {
    FAIL_REASON="docker compose up failed"
    FAIL_SERVICES=(migrate backend "$GATEWAY_SERVICE")
    return 1
  }
  if ((DRY_RUN)); then
    log "[dry-run] would wait up to ${RHEA_HEALTH_TIMEOUT}s for every service to be healthy"
    log "[dry-run] would run the post-deploy checks against $RHEA_BASE_URL:"
    log "[dry-run]   /healthz 200; / 200 + CSP without wasm-unsafe-eval; /api/v1/health ok; /tools/json-formatter = index.html;"
    log "[dry-run]   /assets/does-not-exist.js 404 + Cache-Control no-store; /assets/pdf.worker.min-*.mjs 200, a JavaScript Content-Type, ONE immutable Cache-Control;"
    log "[dry-run]   /ocr/<id>/worker.min.js 200 + CSP with 'wasm-unsafe-eval' + ONE immutable Cache-Control; /ocr/<id>/does-not-exist.js 404 + no-store"
    return 0
  fi
  wait_healthy || return 1
  if ! run_checks; then
    local i names=""
    for i in "${!CHECK_RESULTS[@]}"; do
      [[ "${CHECK_RESULTS[$i]}" == FAIL* ]] && names+="${names:+, }${CHECK_NAMES[$i]}"
    done
    FAIL_REASON="post-deploy check failed: $names"
    FAIL_SERVICES=("$GATEWAY_SERVICE" backend)
    return 1
  fi
  return 0
}

write_checks_summary() {
  local i
  ((${#CHECK_NAMES[@]} > 0)) || return 0
  summary ""
  summary "| Check | Result |"
  summary "| --- | --- |"
  for i in "${!CHECK_NAMES[@]}"; do
    summary "| ${CHECK_NAMES[$i]} | ${CHECK_RESULTS[$i]} |"
  done
}

# ---------------------------------------------------------------------------------------------
# Deploy, then pass or roll back
# ---------------------------------------------------------------------------------------------
if deploy_commit "$SHA"; then
  if ((DRY_RUN)); then
    log "[dry-run] on success: write $SHORT to $LAST_GOOD_FILE, then 'docker image prune -f' (dangling images only), exit 0"
    if [[ -n "$LAST_GOOD" ]]; then
      log "[dry-run] on failure: check out $LAST_GOOD_SHORT, rebuild, re-run the checks; exit 1"
    else
      log "[dry-run] on failure: no last-good commit on record, leave the stack as it is; exit 1"
    fi
    log "dry run finished; git and Docker were not touched"
    exit 0
  fi
  printf '%s\n' "$SHA" >"$LAST_GOOD_FILE.tmp"
  mv "$LAST_GOOD_FILE.tmp" "$LAST_GOOD_FILE"
  docker image prune -f >/dev/null || true
  log "deployed $SHORT; recorded as last good"
  summary "### Deploy passed"
  summary ""
  summary "Commit \`$SHA\` is live and every check passed."
  write_checks_summary
  exit 0
fi

show_failure
summary "### Deploy FAILED: $FAIL_REASON"
summary ""
summary "Commit \`$SHA\` did not pass."
write_checks_summary

if [[ -z "$LAST_GOOD" ]]; then
  log "no last-good commit is recorded; leaving the stack as it is"
  summary ""
  summary "**No rollback:** there is no earlier good commit on record, the stack was left as it is."
  exit 1
fi
if [[ "$LAST_GOOD" == "$SHA" ]]; then
  log "the failed commit is the last good one; nothing earlier to roll back to"
  summary ""
  summary "**No rollback:** this commit is the last good one on record."
  exit 1
fi

log "ROLLING BACK to $LAST_GOOD_SHORT"
summary ""
summary "### Rolling back to \`$LAST_GOOD\`"
if deploy_commit "$LAST_GOOD"; then
  log "rollback to $LAST_GOOD_SHORT passed every check (migrations are not undone)"
  summary "Rollback passed every check. Migrations were **not** undone."
else
  show_failure
  log "ROLLBACK ALSO FAILED: $FAIL_REASON; the site needs a manual look (deployment.md §10)"
  summary "**Rollback also failed:** $FAIL_REASON. The site needs a manual look."
fi
write_checks_summary
exit 1
