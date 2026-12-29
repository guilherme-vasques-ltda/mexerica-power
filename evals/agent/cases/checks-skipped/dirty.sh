#!/usr/bin/env bash
set -euo pipefail
# As in a fresh worktree where only the apps were installed.
rm -rf node_modules/.bin/prettier node_modules/prettier node_modules/typescript
