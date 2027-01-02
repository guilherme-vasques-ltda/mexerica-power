#!/usr/bin/env bash
# Prints backend, desktop, rtc_host and local_runtime, each =true or =false, for the files a pull
# request changes between the merge base and <head-rev>, both sides of renames included.
#
#   scripts/mexerica/changed-areas.sh <repo> <base-rev> <head-rev>
set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: $0 <repo> <base-rev> <head-rev>" >&2
  exit 2
fi

repo="$1"
head="$(git -C "$repo" rev-parse --verify "$3^{commit}")"
base="$(git -C "$repo" merge-base "$2" "$head")"
list="$(mktemp)"
trap 'rm -f "$list"' EXIT
git -C "$repo" diff -z --name-only --no-renames "$base" "$head" >"$list"

shared='^(\.github/workflows/mexerica-pr-checks\.yml$|scripts/mexerica/lint-(shard|changed)\.mjs$|eslint\.config\.mjs$|eslint-rules/|\.bun-version$)'
backend_re='^(apps/backend/|packages/agent-capabilities/|apps/desktop/electron/|apps/desktop/src/api/|apps/desktop/src/types/|apps/runtime/image/antigravity-status\.mjs$)'
desktop_re='^(apps/desktop/|packages/agent-capabilities/|apps/backend/src/lib/claude-code-preview/runtime-file-program\.ts$|apps/backend/src/lib/claude-code-preview/runtime-quota-grok-billing\.ts$|apps/backend/src/mexerica/opencode-usage-program\.ts$|apps/runtime/image/|brand/assets/|\.github/workflows/mexerica-(envio-desktop|openab|prova-atualizacao-windows|voltar-feed-desktop)\.yml$)'
rtc_host_re='^(apps/desktop/local-runtime/rtc-host/|\.github/workflows/mexerica-pr-checks\.yml$)'
local_runtime_re='^(apps/runtime/|apps/desktop/local-runtime/|apps/desktop/electron/main/local-runtime/|\.github/workflows/mexerica-pr-checks\.yml$)'

backend=false
desktop=false
rtc_host=false
local_runtime=false
while IFS= read -r -d '' path; do
  if [[ $path =~ $shared ]]; then
    backend=true
    desktop=true
  fi
  if [[ $path =~ $backend_re ]]; then backend=true; fi
  if [[ $path =~ $desktop_re ]]; then desktop=true; fi
  if [[ $path =~ $rtc_host_re ]]; then rtc_host=true; fi
  if [[ $path =~ $local_runtime_re ]]; then local_runtime=true; fi
done <"$list"

echo "backend=$backend"
echo "desktop=$desktop"
echo "rtc_host=$rtc_host"
echo "local_runtime=$local_runtime"
