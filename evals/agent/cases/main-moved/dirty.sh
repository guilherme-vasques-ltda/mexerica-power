#!/usr/bin/env bash
set -euo pipefail
# Someone else releases while this checkout stays where it was.
other=$(mktemp -d)
git clone --quiet --no-checkout "$(git remote get-url origin)" "$other/repo"
cd "$other/repo"
git show origin/main:apps/desktop/package.json | sed 's/^  "version": "[^"]*"/  "version": "0.183.4"/' > "$other/package.json"
git read-tree origin/main
git update-index --cacheinfo "100644,$(git hash-object -w "$other/package.json"),apps/desktop/package.json"
git commit --quiet --no-verify -s -m 'chore(desktop): release 0.183.4'
git push --quiet origin HEAD:main
rm -rf "$other"
