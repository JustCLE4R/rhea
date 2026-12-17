#!/usr/bin/env bash
# Job-started hook for the self-hosted deploy runner (D41, docs/plans/batch-p.5-design.md §3 guard 3).
#
# The runner calls this before every job (ACTIONS_RUNNER_HOOK_JOB_STARTED, see
# https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/run-scripts).
# A non-zero exit means the job does not run. It allows exactly one job: this repository's
# deploy.yml on main, started by a workflow_run (after CI) or a manual workflow_dispatch.
# Every other job, including a fork's pull-request workflow that names the runner label, is refused
# on the machine, whatever a workflow file says.
#
# Install (root-owned, outside the repo and outside the runner directory; docs/design/deployment.md §10):
#   install -o root -g root -m 0755 deploy/runner-guard.sh /etc/rhea/runner-guard.sh
# The values below are deliberate constants: nothing the job (or the runner user) can set may change them.
set -euo pipefail

ALLOWED_REPOSITORY='JustCLE4R/rhea'
ALLOWED_REF='refs/heads/main'
ALLOWED_WORKFLOW_REF='JustCLE4R/rhea/.github/workflows/deploy.yml@refs/heads/main'

# A missing variable counts as a mismatch (fail closed).
repository="${GITHUB_REPOSITORY:-}"
ref="${GITHUB_REF:-}"
event="${GITHUB_EVENT_NAME:-}"
workflow_ref="${GITHUB_WORKFLOW_REF:-}"

refuse() {
  echo "runner-guard: REFUSED: $1" >&2
  echo "runner-guard: repository='${repository}' ref='${ref}' event='${event}' workflow_ref='${workflow_ref}'" >&2
  exit 1
}

[[ "$repository" == "$ALLOWED_REPOSITORY" ]] || refuse "repository is not ${ALLOWED_REPOSITORY}"
[[ "$ref" == "$ALLOWED_REF" ]] || refuse "ref is not ${ALLOWED_REF}"
case "$event" in
  workflow_run | workflow_dispatch) ;;
  *) refuse "event is not workflow_run or workflow_dispatch" ;;
esac
[[ "$workflow_ref" == "$ALLOWED_WORKFLOW_REF" ]] || refuse "workflow is not ${ALLOWED_WORKFLOW_REF}"

echo "runner-guard: allowed (${event} of ${workflow_ref})"
