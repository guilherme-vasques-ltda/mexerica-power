#!/usr/bin/env bash
# Decides the required verdict of a pull request to main from facts gathered
# outside the pull request's reach by the Mexerica PR verdict workflow, which
# always runs from main. Reads the facts from the environment.
#
#   RUN_PATH         workflow file of the Mexerica PR checks run being judged
#   RUN_EVENT        event of that run (must be pull_request)
#   RUN_HEAD_SHA     commit that run checked
#   RUN_CONCLUSION   conclusion of that run
#   OK_JOB           conclusion of its "Mexerica PR checks ok" job
#   PR_HEAD_SHA      the pull request's current head
#   CHANGED_PATHS    file listing every path the pull request adds, changes,
#                    removes or renames from; one per line
#   PATHS_COMPLETE   true when CHANGED_PATHS lists every changed file
#   HEAD_APPROVED    true when a repository admin approved PR_HEAD_SHA itself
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

[[ ${RUN_PATH:-} == "$checks_workflow" ]] ||
  fail "the run came from '${RUN_PATH:-missing}', not $checks_workflow"
[[ ${RUN_EVENT:-} == pull_request ]] ||
  fail "the run was triggered by '${RUN_EVENT:-missing}', not pull_request"
[[ -n ${PR_HEAD_SHA:-} && ${RUN_HEAD_SHA:-} == "$PR_HEAD_SHA" ]] ||
  fail "the run checked '${RUN_HEAD_SHA:-missing}', not the pull request's head '${PR_HEAD_SHA:-missing}'"
[[ ${RUN_CONCLUSION:-} == success ]] ||
  fail "the run concluded '${RUN_CONCLUSION:-missing}', not success"
[[ ${OK_JOB:-} == success ]] ||
  fail "Mexerica PR checks ok was '${OK_JOB:-missing}', not success"

touches_github=false
if [[ ${PATHS_COMPLETE:-} != true || ! -r ${CHANGED_PATHS:-} ]]; then
  touches_github=true
  echo "The list of changed files is incomplete, so it is treated as changing .github/."
elif grep -q '^\.github/' "$CHANGED_PATHS"; then
  touches_github=true
fi
if [[ $touches_github == true && ${HEAD_APPROVED:-} != true ]]; then
  fail "the pull request changes .github/, so a repository admin must approve its head before the run counts"
fi

if [[ $status -eq 0 ]]; then
  echo "The checks ran from main's workflow on the pull request's head and passed."
fi
exit $status
