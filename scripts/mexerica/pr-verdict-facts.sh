#!/usr/bin/env bash
# Gathers, through the GitHub API, the facts scripts/mexerica/pr-verdict.sh
# judges, for one Mexerica PR checks run (RUN_ID) or one pull request
# (PR_NUMBER, judged on its newest run). Reads nothing from the pull request's
# files. Needs GH_TOKEN with actions, contents and pull-requests read, REPO as
# owner/name, and OUT, a directory for the list of changed paths.
#
# Every fact is tied to one snapshot of the pull request: its base and head
# commits are read once, the changed paths come from comparing exactly those
# two commits, and the pull request is read again at the end so the decision
# can refuse when its head or base moved in between.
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
base_sha="$(jq -r .base.sha <<<"$pr")"
head_repo="$(jq -r '.head.repo.full_name // ""' <<<"$pr")"

checks_workflow_id="$(gh api "repos/$REPO/actions/workflows/mexerica-pr-checks.yml" --jq .id)"
if [[ -z ${RUN_ID:-} ]]; then
  run="$(gh api "repos/$REPO/actions/workflows/$checks_workflow_id/runs?event=pull_request&head_sha=$head_sha&per_page=1" |
    jq '.workflow_runs[0] // {}')"
fi

ok_job=""
run_id="$(jq -r '.id // empty' <<<"$run")"
if [[ -n $run_id ]]; then
  attempt="$(jq -r .run_attempt <<<"$run")"
  ok_job="$(gh api --paginate "repos/$REPO/actions/runs/$run_id/attempts/$attempt/jobs?per_page=100" |
    jq -rs '[.[].jobs[] | select(.name == "Mexerica PR checks ok")] | if length == 1 then .[0].conclusion // "" else "" end')"
fi

# The paths between the merge base and exactly the head being judged. The
# compare API lists at most 300 files, so 300 is reported as incomplete.
gh api "repos/$REPO/compare/$base_sha...$head_sha" >"$OUT/compare.json"
paths="$OUT/changed-paths"
jq -r '.files[] | .filename, (.previous_filename // empty)' "$OUT/compare.json" >"$paths"
paths_complete=false
[[ "$(jq '.files | length' "$OUT/compare.json")" -lt 300 ]] && paths_complete=true

# Every review in the order it was given, each marked with whether its author
# is a repository admin now (looked up only for authors who approved). pr-verdict.sh decides which ones count. A failed
# permission lookup stops the gathering instead of reading as "not admin".
reviews="$OUT/reviews.json"
gh api --paginate "repos/$REPO/pulls/$PR_NUMBER/reviews?per_page=100" |
  jq -s '[.[][] | {login: .user.login, state, commit_id}]' >"$OUT/raw-reviews.json"
echo '{}' >"$OUT/admins.json"
for login in $(jq -r '[.[] | select(.state == "APPROVED") | .login] | unique | .[]' "$OUT/raw-reviews.json"); do
  if ! permission="$(gh api "repos/$REPO/collaborators/$login/permission")"; then
    echo "Could not read the permission of reviewer $login" >&2
    exit 1
  fi
  jq --arg login "$login" --argjson p "$permission" \
    '.[$login] = ($p.permission == "admin" or $p.role_name == "admin" or $p.user.permissions.admin == true)' \
    "$OUT/admins.json" >"$OUT/admins.next" && mv "$OUT/admins.next" "$OUT/admins.json"
done
jq --slurpfile admins "$OUT/admins.json" '[.[] | .admin = ($admins[0][.login] // false)]' \
  "$OUT/raw-reviews.json" >"$reviews"

pr_now="$(gh api "repos/$REPO/pulls/$PR_NUMBER")"

# One KEY=value per line: a value that holds a line break would add a line,
# so it stops the gathering instead.
emit() {
  local line
  for line in "$@"; do
    if [[ $line == *$'\n'* || $line == *$'\r'* ]]; then
      echo "A fact holds a line break: ${line%%=*}" >&2
      exit 1
    fi
    printf '%s\n' "$line"
  done
}

emit \
  "PR_NUMBER=$PR_NUMBER" \
  "PR_HEAD_SHA=$head_sha" \
  "PR_BASE_SHA=$base_sha" \
  "PR_HEAD_REPO=$head_repo" \
  "PR_HEAD_SHA_NOW=$(jq -r '.head.sha // ""' <<<"$pr_now")" \
  "PR_BASE_SHA_NOW=$(jq -r '.base.sha // ""' <<<"$pr_now")" \
  "PR_STATE_NOW=$(jq -r '.state // ""' <<<"$pr_now")" \
  "CHECKS_WORKFLOW_ID=$checks_workflow_id" \
  "RUN_WORKFLOW_ID=$(jq -r '.workflow_id // ""' <<<"$run")" \
  "RUN_PATH=$(jq -r '.path // ""' <<<"$run" | sed 's/@.*//')" \
  "RUN_EVENT=$(jq -r '.event // ""' <<<"$run")" \
  "RUN_HEAD_SHA=$(jq -r '.head_sha // ""' <<<"$run")" \
  "RUN_HEAD_REPO=$(jq -r '.head_repository.full_name // ""' <<<"$run")" \
  "RUN_CONCLUSION=$(jq -r '.conclusion // ""' <<<"$run")" \
  "OK_JOB=$ok_job" \
  "CHANGED_PATHS=$paths" \
  "PATHS_COMPLETE=$paths_complete" \
  "REVIEWS=$reviews"
