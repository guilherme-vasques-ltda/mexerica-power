#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Runs one Gmail, Google Drive or Google Calendar tool through the session owner's Mexerica Plugins
# connection and prints the JSON answer ({successful, data, error}).
set -euo pipefail
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: composio.sh <teamId> <GMAIL_…|GOOGLEDRIVE_…|GOOGLECALENDAR_… tool> ['<arguments JSON>']" >&2
  exit 2
fi
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# With several connected accounts, GOOGLE_CONNECTION_ID names the one for this call.
exec bash "$script_dir/../../_runtime/scripts/composio-execute.sh" 'Google Workspace' "${GOOGLE_CONNECTION_ID:-}" "$@"
