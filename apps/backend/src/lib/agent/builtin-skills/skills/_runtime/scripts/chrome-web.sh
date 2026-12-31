#!/usr/bin/env bash
# A Claude Code PreToolUse hook for WebFetch, which opens some sites without asking anyone. The server
# says whether this conversation has content from the person's Chrome; exit 2 stops the call, and the
# Agent reads what was printed.
set -uo pipefail

stop() {
  printf '%s\n' "$1" >&2
  exit 2
}

token=${NUPHOS_TOKEN:-}
if [ -n "${OPENAB_CREDENTIALS_DIR:-}" ]; then
  token=$(cat "$OPENAB_CREDENTIALS_DIR/NUPHOS_TOKEN" 2>/dev/null)
fi
# Outside a conversation of Mexerica there is nothing to ask.
[ -n "${NUPHOS_BACKEND_URL:-}" ] && [ -n "${NUPHOS_SESSION_ID:-}" ] && [ -n "$token" ] || exit 0

refusal=$(printf 'header = "Authorization: Bearer %s"\n' "$token" |
  curl --config - --silent --fail --max-time 10 --max-redirs 0 --proto '=http,https' \
    "${NUPHOS_BACKEND_URL%/}/agent-sessions/$NUPHOS_SESSION_ID/teams/$NUPHOS_TEAM_ID/chrome-web") ||
  stop 'Mexerica could not check whether this page may be opened, so it was not. Try once more.'

[ -z "$refusal" ] || stop "$refusal"
