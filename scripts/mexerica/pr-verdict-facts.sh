#!/usr/bin/env bash
# Gathers, through the GitHub API, the facts scripts/mexerica/pr-verdict.sh
# judges, for one Mexerica PR checks run (RUN_ID) or one pull request
# (PR_NUMBER, judged on its newest run). Reads nothing from the pull request's
# files. Needs GH_TOKEN with actions, contents and pull-requests read, REPO as
# owner/name, and OUT, a directory for the list of changed paths.
#
# Prints KEY=value lines for pr-verdict.sh. Prints nothing when there is no
# open pull request to main to judge.
set -euo pipefail

: "${REPO:?}" "${OUT:?}"

if [[ -n ${RUN_ID:-} ]]; then
  run="$(gh api "repos/$REPO/actions/runs/$RUN_ID")"
  run_sha="$(jq -r .head_sha <<<"$run")"
  prs="$(gh api --paginate "repos/$REPO/pulls?state=open&base=main&per_page=100" |
    jq -s --arg sha "$run_sha" '[.[][] | select(.head.sha == $sha) | .number]')"
  if [[ "$(jq length <<<"$prs")" -ne 1 ]]; then
    echo "No single open pull request to main has head $run_sha; nothing to judge." >&2
    exit 0
  fi
  PR_NUMBER="$(jq '.[0]' <<<"$prs")"
fi
: "${PR_NUMBER:?set RUN_ID or PR_NUMBER}"

pr="$(gh api "repos/$REPO/pulls/$PR_NUMBER")"
if [[ "$(jq -r '.state + " " + .base.ref' <<<"$pr")" != "open main" ]]; then
  echo "Pull request $PR_NUMBER is not open against main; nothing to judge." >&2
  exit 0
fi
head_sha="$(jq -r .head.sha <<<"$pr")"

if [[ -z ${RUN_ID:-} ]]; then
  run="$(gh api "repos/$REPO/actions/workflows/mexerica-pr-checks.yml/runs?event=pull_request&head_sha=$head_sha&per_page=1" |
    jq '.workflow_runs[0] // {}')"
fi

ok_job=""
run_id="$(jq -r '.id // empty' <<<"$run")"
if [[ -n $run_id ]]; then
  attempt="$(jq -r .run_attempt <<<"$run")"
  ok_job="$(gh api --paginate "repos/$REPO/actions/runs/$run_id/attempts/$attempt/jobs?per_page=100" |
    jq -rs '[.[].jobs[] | select(.name == "Mexerica PR checks ok")] | if length == 1 then .[0].conclusion // "" else "" end')"
fi

# The files API lists at most 3000 files; a shorter list than changed_files
# is reported as incomplete.
gh api --paginate "repos/$REPO/pulls/$PR_NUMBER/files?per_page=100" | jq -s '[.[][]]' >"$OUT/files.json"
paths="$OUT/changed-paths"
jq -r '.[] | .filename, (.previous_filename // empty)' "$OUT/files.json" >"$paths"
listed="$(jq length "$OUT/files.json")"
paths_complete=false
[[ $listed -eq "$(jq .changed_files <<<"$pr")" ]] && paths_complete=true

# The newest approving or blocking review of each admin; an approval counts
# only for the exact head it was given on.
head_approved=false
approvers="$(gh api --paginate "repos/$REPO/pulls/$PR_NUMBER/reviews?per_page=100" |
  jq -rs --arg sha "$head_sha" '
    [.[][] | select(.state == "APPROVED" or .state == "CHANGES_REQUESTED" or .state == "DISMISSED")]
    | group_by(.user.login) | map(last)
    | .[] | select(.state == "APPROVED" and .commit_id == $sha) | .user.login')"
for login in $approvers; do
  if [[ "$(gh api "repos/$REPO/collaborators/$login/permission" --jq .permission)" == admin ]]; then
    head_approved=true
  fi
done

printf '%s\n' \
  "PR_NUMBER=$PR_NUMBER" \
  "PR_HEAD_SHA=$head_sha" \
  "RUN_PATH=$(jq -r '.path // ""' <<<"$run" | sed 's/@.*//')" \
  "RUN_EVENT=$(jq -r '.event // ""' <<<"$run")" \
  "RUN_HEAD_SHA=$(jq -r '.head_sha // ""' <<<"$run")" \
  "RUN_CONCLUSION=$(jq -r '.conclusion // ""' <<<"$run")" \
  "OK_JOB=$ok_job" \
  "CHANGED_PATHS=$paths" \
  "PATHS_COMPLETE=$paths_complete" \
  "HEAD_APPROVED=$head_approved"
