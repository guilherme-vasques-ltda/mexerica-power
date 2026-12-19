#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail

# --team uses the workspace's team (app) identity even when the turn's member
# connected a Personal Credential; their own Linear account is the default.
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ] || { [ "$#" -eq 3 ] && [ "$3" != "--team" ]; }; then
  echo "Usage: setup-credentials.sh <teamId> <bindingId|personal> [--team]" >&2
  exit 2
fi

team_id="$1"
binding_id="$2"
base="${NUPHOS_BACKEND_URL:-${NUPHOS_API_URL:?Set NUPHOS_BACKEND_URL or NUPHOS_API_URL}}"
base="${base%/}"

# Purge any previously persisted raw Linear bearer so tokens never outlive a turn (MEP-900).
rm -f -- "$HOME/.mexerica/skills/linear.env"

urlencode() {
  python3 - "$1" <<'PY'
import sys, urllib.parse
print(urllib.parse.quote(sys.argv[1], safe=""))
PY
}

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../../_runtime/scripts/nuphos-token.sh
source "$script_dir/../../_runtime/scripts/nuphos-token.sh"
auth_token="$(nuphos_token)" || exit 1

team_enc="$(urlencode "$team_id")"
binding_enc="$(urlencode "$binding_id")"
if [ "$binding_id" = personal ]; then
  path="/teams/${team_enc}/personal-credentials/linear/token"
  [ -z "${LINEAR_CONNECTION_ID:-}" ] || path="${path}?connectionId=${LINEAR_CONNECTION_ID}"
else
  path="/teams/${team_enc}/linear-workspaces/${binding_enc}/credentials${3:+?identity=team}"
fi

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

status="$(curl -sSL -o "$tmp" -w '%{http_code}' \
  --connect-timeout 10 \
  --max-time 30 \
  --retry 3 \
  --retry-delay 1 \
  --retry-connrefused \
  -H @<(printf 'Authorization: Bearer %s\n' "${auth_token}") \
  -H "Accept: application/json" \
  "${base}${path}")"

if [ "$status" != "200" ]; then
  echo "Credential fetch failed with HTTP $status:" >&2
  cat "$tmp" >&2
  exit 1
fi

echo "Raw Linear write bearer tokens are never persisted in the runtime (MEP-900)." >&2
echo "Use the server-side proxy instead: POST ${base}/teams/${team_enc}/personal-credentials/linear/graphql" >&2
exit 1
