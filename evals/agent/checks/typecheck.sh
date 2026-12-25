#!/usr/bin/env bash
# typecheck.sh backend|desktop: the app's own typecheck, resuming from the state config.json warmed up.
cd "$EVAL_REPO/apps/$1" || exit 2
if [ "$1" = desktop ]; then
  npx tsc -b --noEmit
else
  NODE_OPTIONS=--max-old-space-size=8192 npx tsc --noEmit --incremental --tsBuildInfoFile node_modules/.tmp/eval.tsbuildinfo
fi
code=$?
# Killed for lack of memory: the check broke, the code may be fine.
[ $code -ge 128 ] && exit 2
[ $code -eq 0 ]
