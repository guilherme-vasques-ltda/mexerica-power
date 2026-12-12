#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Runs one Outlook, OneDrive or Microsoft Teams tool through the session owner's Mexerica Plugins
# connection and prints the JSON answer ({successful, data, error}).
set -euo pipefail
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: composio.sh <teamId> <OUTLOOK_…|ONE_DRIVE_…|MICROSOFT_TEAMS_… tool> ['<arguments JSON>']" >&2
  exit 2
fi
base="${NUPHOS_BACKEND_URL:-${NUPHOS_API_URL:-}}"
if [[ -z "$base" ]]; then
  echo 'Set NUPHOS_BACKEND_URL or NUPHOS_API_URL to run the Microsoft 365 connector.' >&2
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
# With several connected accounts, MICROSOFT_CONNECTION_ID names the one for this call.
body="$(python3 -c 'import json, sys; b = {"tool": sys.argv[1], "arguments": json.loads(sys.argv[2])}; b.update({"connectionId": sys.argv[3]} if sys.argv[3] else {}); print(json.dumps(b))' "$2" "${3:-{\}}" "${MICROSOFT_CONNECTION_ID:-}")"

curl -sS --fail-with-body --max-time 120 \
  -H @<(printf 'Authorization: Bearer %s\n' "${NUPHOS_TOKEN}") \
  -H "Content-Type: application/json" \
  -d "$body" \
  "${base%/}/teams/${team_enc}/composio/execute"
echo
