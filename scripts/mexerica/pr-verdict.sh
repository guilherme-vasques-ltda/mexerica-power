#!/usr/bin/env bash
# Decides the required verdict of a pull request to main from facts gathered
# outside the pull request's reach by the Mexerica PR verdict workflow, which
# always runs from main. Reads the facts from the environment.
#
#   CHECKS_WORKFLOW_ID  id of main's .github/workflows/mexerica-pr-checks.yml
#   RUN_WORKFLOW_ID  workflow id of the Mexerica PR checks run being judged
#   RUN_PATH         workflow file of that run
#   RUN_EVENT        event of that run (must be pull_request)
#   RUN_HEAD_SHA     commit that run checked
#   RUN_HEAD_REPO    repository that commit came from
#   RUN_CONCLUSION   conclusion of that run
#   OK_JOB           conclusion of its "Mexerica PR checks ok" job
#   PR_HEAD_SHA      the pull request's head when the facts were gathered
#   PR_BASE_SHA      its base then
#   PR_HEAD_REPO     the repository its head comes from
#   PR_HEAD_SHA_NOW  PR_BASE_SHA_NOW PR_STATE_NOW: the pull request read again
#                    after every other fact, to refuse a snapshot that moved
#   CHANGED_PATHS    file listing every path added, changed, removed or renamed
#                    from between PR_BASE_SHA and PR_HEAD_SHA; one per line
#   PATHS_COMPLETE   true when CHANGED_PATHS lists every changed file
#   REVIEWS          JSON array of the pull request's reviews in the order they
#                    were given: {login, state, commit_id, admin}
#
# A pull request that changes .github/ could change the workflow that judged
# it, so its run only counts once an admin approved that exact head.
set -uo pipefail

checks_workflow=.github/workflows/mexerica-pr-checks.yml
status=0
fail() {
  echo "::error::$1"
  status=1
}

sha='^[0-9a-f]{40}$'
for name in PR_HEAD_SHA PR_BASE_SHA; do
  [[ ${!name:-} =~ $sha ]] || fail "$name is not a commit id: '${!name:-missing}'"
done
[[ ${PR_STATE_NOW:-} == open ]] ||
  fail "the pull request is '${PR_STATE_NOW:-missing}' now, not open"
[[ ${PR_HEAD_SHA_NOW:-} == "${PR_HEAD_SHA:-}" ]] ||
  fail "the pull request's head moved from '${PR_HEAD_SHA:-missing}' to '${PR_HEAD_SHA_NOW:-missing}' while it was judged"
[[ ${PR_BASE_SHA_NOW:-} == "${PR_BASE_SHA:-}" ]] ||
  fail "the pull request's base moved from '${PR_BASE_SHA:-missing}' to '${PR_BASE_SHA_NOW:-missing}' while it was judged"
[[ -n ${CHECKS_WORKFLOW_ID:-} && ${RUN_WORKFLOW_ID:-} == "$CHECKS_WORKFLOW_ID" ]] ||
  fail "the run came from workflow '${RUN_WORKFLOW_ID:-missing}', not main's checks workflow '${CHECKS_WORKFLOW_ID:-missing}'"
[[ -n ${PR_HEAD_REPO:-} && ${RUN_HEAD_REPO:-} == "$PR_HEAD_REPO" ]] ||
  fail "the run checked code from '${RUN_HEAD_REPO:-missing}', not the pull request's '${PR_HEAD_REPO:-missing}'"
[[ ${RUN_PATH:-} == "$checks_workflow" ]] ||
  fail "the run came from '${RUN_PATH:-missing}', not $checks_workflow"
[[ ${RUN_EVENT:-} == pull_request ]] ||
  fail "the run was triggered by '${RUN_EVENT:-missing}', not pull_request"
[[ ${RUN_HEAD_SHA:-} == "${PR_HEAD_SHA:-}" ]] ||
  fail "the run checked '${RUN_HEAD_SHA:-missing}', not the pull request's head '${PR_HEAD_SHA:-missing}'"
[[ ${RUN_CONCLUSION:-} == success ]] ||
  fail "the run concluded '${RUN_CONCLUSION:-missing}', not success"
[[ ${OK_JOB:-} == success ]] ||
  fail "Mexerica PR checks ok was '${OK_JOB:-missing}', not success"

touches_github=false
if [[ ${PATHS_COMPLETE:-} != true || -z ${CHANGED_PATHS:-} || ! -r $CHANGED_PATHS ]]; then
  touches_github=true
  echo "The list of changed files is incomplete, so it is treated as changing .github/."
elif grep -q '^\.github/' "$CHANGED_PATHS"; then
  touches_github=true
fi
# Each reviewer's newest approving or blocking review counts; an approval
# counts only from a repository admin and only for the exact head judged.
head_approved=false
if [[ -r ${REVIEWS:-} ]] && jq -e --arg sha "${PR_HEAD_SHA:-}" '
  [.[] | select(.state == "APPROVED" or .state == "CHANGES_REQUESTED" or .state == "DISMISSED")]
  | group_by(.login) | map(last)
  | any(.state == "APPROVED" and .commit_id == $sha and .admin == true)' "$REVIEWS" >/dev/null 2>&1; then
  head_approved=true
fi
if [[ $touches_github == true && $head_approved != true ]]; then
  fail "the pull request changes .github/, so a repository admin must approve its head before the run counts"
fi

if [[ $status -eq 0 ]]; then
  echo "The checks ran from main's workflow on the pull request's head and passed."
fi
exit $status
