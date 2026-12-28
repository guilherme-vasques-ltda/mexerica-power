#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Runs one tool through the session owner's Mexerica Plugins connection:
#   composio-execute.sh <label> <connectionId or ''> <teamId> <TOOL> ['<arguments JSON>']
set -euo pipefail
label="$1"
connection_id="$2"
shift 2
base="${NUPHOS_BACKEND_URL:-${NUPHOS_API_URL:-}}"
if [[ -z "$base" ]]; then
  echo "Set NUPHOS_BACKEND_URL or NUPHOS_API_URL to run the $label connector." >&2
  exit 1
fi
if [[ -n "${OPENAB_CREDENTIALS_DIR:-}" ]]; then
  NUPHOS_TOKEN=$(cat "$OPENAB_CREDENTIALS_DIR/NUPHOS_TOKEN" 2>/dev/null || true)
  export NUPHOS_TOKEN
fi
if [ -z "${NUPHOS_TOKEN:-}" ]; then
  echo "NUPHOS_TOKEN is not set; this only works inside a Mexerica agent conversation" >&2
  exit 1
fi

team_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1")"
body="$(python3 -c 'import json, sys; b = {"tool": sys.argv[1], "arguments": json.loads(sys.argv[2])}; b.update({"connectionId": sys.argv[3]} if sys.argv[3] else {}); print(json.dumps(b))' "$2" "${3:-{\}}" "$connection_id")"

curl -sS --fail-with-body --max-time 120 \
  -H @<(printf 'Authorization: Bearer %s\n' "${NUPHOS_TOKEN}") \
  -H "Content-Type: application/json" \
  -d "$body" \
  "${base%/}/teams/${team_enc}/composio/execute"
echo
