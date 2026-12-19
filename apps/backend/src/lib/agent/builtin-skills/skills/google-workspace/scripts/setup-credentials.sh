#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail
if [[ -n "${OPENAB_CREDENTIALS_DIR:-}" ]]; then
  NUPHOS_TOKEN=$(cat "$OPENAB_CREDENTIALS_DIR/NUPHOS_TOKEN" 2>/dev/null || true)
  export NUPHOS_TOKEN
fi

if [ "$#" -ne 2 ] || { [ "$2" != "gmail" ] && [ "$2" != "google-drive" ] && [ "$2" != "google-calendar" ]; }; then
  echo "Usage: setup-credentials.sh <teamId> <gmail|google-drive|google-calendar>" >&2
  exit 2
fi

team_id="$1"
provider="$2"
# Purge any previously persisted direct OAuth token so raw write bearers never outlive a turn (MEP-900).
rm -f -- "$HOME/.google/${provider}.env" "$HOME/.google/gmail.env" "$HOME/.google/google-drive.env" "$HOME/.google/google-calendar.env"

base="${NUPHOS_BACKEND_URL:-${NUPHOS_API_URL:-}}"
if [[ -z "$base" ]]; then
  echo 'Set NUPHOS_BACKEND_URL or NUPHOS_API_URL to run the Google Workspace connector.' >&2
  exit 1
fi
base="${base%/}"

if [ -z "${NUPHOS_TOKEN:-}" ]; then
  echo "NUPHOS_TOKEN is not set; this handout only works inside a Nuphos agent conversation" >&2
  exit 1
fi

team_enc="$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$team_id")"
read_path="/teams/${team_enc}/personal-credentials/google/read"
send_path="/teams/${team_enc}/personal-credentials/gmail/send"
composio_path="/teams/${team_enc}/composio/execute"

echo "Raw Google Workspace OAuth bearer tokens are never persisted in the runtime (MEP-900)." >&2
echo "Use the server-side proxies instead (no ~/.google/*.env file is created):" >&2
echo "  Direct OAuth read (${provider}): POST ${base}${read_path} {\"provider\":\"${provider}\",\"path\":\"...\"}" >&2
echo "  Direct Gmail send (stamped):     POST ${base}${send_path}" >&2
echo "  Mexerica Plugins (Composio):     POST ${base}${composio_path}" >&2
exit 1
