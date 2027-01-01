#!/usr/bin/env bash
# Decides the single required result of Mexerica PR checks from the jobs it
# needs. Reads the job results and the area flags from the environment.
#
#   CHANGES DCO FORMAT SCRIPTS BACKEND DESKTOP RTC_HOST LOCAL_RUNTIME:
#     success|failure|cancelled|skipped
#   BACKEND_AFFECTED DESKTOP_AFFECTED RTC_HOST_AFFECTED LOCAL_RUNTIME_AFFECTED: true|false, from
#     the changes job
set -uo pipefail

status=0
fail() {
  echo "::error::$1"
  status=1
}

for job in CHANGES DCO FORMAT SCRIPTS; do
  result="${!job:-}"
  if [[ $result != success ]]; then
    fail "$(tr '[:upper:]' '[:lower:]' <<<"$job") must succeed but was '${result:-missing}'"
  fi
done

for area in BACKEND DESKTOP RTC_HOST LOCAL_RUNTIME; do
  affected_var="${area}_AFFECTED"
  affected="${!affected_var:-}"
  result="${!area:-}"
  name="$(tr '[:upper:]' '[:lower:]' <<<"$area")"
  case "$affected" in
    true)
      if [[ $result != success ]]; then
        fail "$name changed, so it must succeed, but was '${result:-missing}'"
      fi
      ;;
    false)
      if [[ $result != skipped ]]; then
        fail "$name did not change, so it must be skipped, but was '${result:-missing}'"
      fi
      ;;
    *)
      fail "the changes job gave no valid flag for $name ('${affected:-missing}')"
      ;;
  esac
done

if [[ $status -eq 0 ]]; then
  echo "Every required check passed, and only unaffected areas were skipped."
fi
exit $status
