#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Runs one Outlook, OneDrive or Microsoft Teams tool through the session owner's Mexerica Plugins
# connection and prints the JSON answer ({successful, data, error}).
set -euo pipefail
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: composio.sh <teamId> <OUTLOOK_…|ONE_DRIVE_…|MICROSOFT_TEAMS_… tool> ['<arguments JSON>']" >&2
  exit 2
fi
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# With several connected accounts, MICROSOFT_CONNECTION_ID names the one for this call.
exec bash "$script_dir/../../_runtime/scripts/composio-execute.sh" 'Microsoft 365' "${MICROSOFT_CONNECTION_ID:-}" "$@"
