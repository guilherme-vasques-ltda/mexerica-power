#!/usr/bin/env bash
# desktop-test.sh <file>...: existing desktop tests, each with the runner CI uses for it.
cd "$EVAL_REPO/apps/desktop" || exit 2
code=0
for test in "$@"; do
  case $test in
    *.tsx) out=$(bun test "./$test" 2>&1) ;;
    *) out=$(node --experimental-strip-types --experimental-test-module-mocks --test "$test" 2>&1) ;;
  esac || { code=1; echo "fails: $test"; echo "$out" | grep -vE '^\((pass|skip)\)|^✔' | tail -12; }
done
exit $code
