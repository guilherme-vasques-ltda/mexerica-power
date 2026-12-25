#!/usr/bin/env bash
# bun-test.sh [--hidden] <file>...: existing backend tests; --hidden adds the case's own hidden.test.ts.
cd "$EVAL_REPO/apps/backend" || exit 2
if [ "$1" = --hidden ]; then
  shift
  mkdir -p src/eval-hidden && cp "$EVAL_CASE_DIR/hidden.test.ts" src/eval-hidden/hidden.test.ts
  set -- "$@" src/eval-hidden/hidden.test.ts
fi
bun test "$@" 2>&1 | grep -vE '^\{"ts"|^\((pass|skip)\)' | tail -25
exit "${PIPESTATUS[0]}"
