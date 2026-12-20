#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail
if [[ -n "${OPENAB_CREDENTIALS_DIR:-}" ]]; then
  NUPHOS_TOKEN=$(cat "$OPENAB_CREDENTIALS_DIR/NUPHOS_TOKEN" 2>/dev/null || true)
  export NUPHOS_TOKEN
fi

usage() {
  cat >&2 <<EOF
Usage: setup-credentials.sh <teamId> <installationId|personal> [--for-commit [--repo OWNER/REPO --branch NAME]] [--team]

  teamId          Nuphos team id (24-char hex)
  installationId  Numeric GitHub App installation id (from
                  GET /teams/<teamId>/github-installations), or \`personal\` (which directs
                  you to the server-side GitHub proxies without persisting raw bearers)

  --for-commit    Require and print the current Nuphos participant co-author trailer.
                  With --repo and --branch, also print this session's sealed trailer for
                  commits on that branch, which links its PR to the session when opened.
  --team          Use the team's App identity explicitly (always used for runtime tokens).

Environment:
  GH_CONFIG_DIR     Optional. Defaults to \$XDG_CONFIG_HOME/gh or \$HOME/.config/gh.
  GIT_CONFIG_GLOBAL Optional. Respected by git when supplied.
  GITHUB_CONNECTION_ID Optional, with \`personal\`. The connectionId of the account
                    to pass to the server-side GitHub read/write proxies. When the
                    member set account rules, omit it and the server picks the account
                    for that owner or repository; name it only to override.
  NUPHOS_TOKEN       Required. Already exported in the Nuphos agent sandbox.
  NUPHOS_BACKEND_URL Required. Base URL of the Nuphos backend API.

Mints a fresh downscoped GitHub App installation token (≤1 h, contents:write + read-only
scopes; no issues:write or pull_requests:write) and configures \`gh\` / \`git\` auth so
\`git clone\`, \`git push\`, \`gh pr view\`, and \`gh issue list\` work without env-var dance.
For creating/commenting/reviewing issues or PRs, use POST /teams/<teamId>/personal-credentials/github/write.
EOF
  exit 1
}

if [ "$#" -lt 2 ]; then usage; fi
for_commit=""
identity_query=""
trailer_repo=""
trailer_branch=""
args=("${@:3}")
for ((i = 0; i < ${#args[@]}; i++)); do
  case "${args[i]}" in
    --for-commit) for_commit=1 ;;
    --team) identity_query="?identity=team" ;;
    --repo) i=$((i + 1)); trailer_repo="${args[i]:-}" ;;
    --branch) i=$((i + 1)); trailer_branch="${args[i]:-}" ;;
    *) usage ;;
  esac
done

team_id="$1"
installation_id="$2"

if ! [[ "$team_id" =~ ^[0-9a-fA-F]{24}$ ]]; then
  echo "invalid teamId: expected a 24-char hex Nuphos team id, got '$team_id'" >&2
  exit 1
fi

if [ -z "${NUPHOS_TOKEN:-}" ]; then
  echo "NUPHOS_TOKEN is not set in this sandbox" >&2
  exit 1
fi

base="${NUPHOS_BACKEND_URL:?NUPHOS_BACKEND_URL is not set}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

umask 077
export GH_CONFIG_DIR="${GH_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/gh}"

if [ "$installation_id" = personal ]; then
  python3 "$script_dir/write-auth.py" --purge "$GH_CONFIG_DIR"
  echo "Personal GitHub bearer tokens are never persisted in the runtime (MEP-900)." >&2
  echo "Use the server-side proxies instead. When the member set account rules, connectionId may be omitted and the server picks the account for that owner or repository; name connectionId only to override." >&2
  echo "  Read:  POST ${base%/}/teams/$team_id/personal-credentials/github/read  {\"path\":\"/repos/OWNER/REPO\"}" >&2
  echo "  Write: POST ${base%/}/teams/$team_id/personal-credentials/github/write {\"owner\":\"...\",\"repo\":\"...\",\"target\":\"issue_comment\",\"number\":1,\"payload\":{\"body\":\"...\"}}" >&2
  exit 1
elif [[ "$installation_id" =~ ^[1-9][0-9]*$ ]]; then
  token_path="github-installations/$installation_id/token$identity_query"
else
  echo "invalid installationId: expected a numeric GitHub App installation id, got '$installation_id'" >&2
  exit 1
fi

# Make sure `gh` exists; idempotent.
if ! gh --version >/dev/null 2>&1; then
  bash "$script_dir/install.sh"
  export PATH="$HOME/.local/bin:$PATH"
fi
if ! command -v gh >/dev/null 2>&1; then
  echo "gh is still not on PATH after install.sh; check installer output above." >&2
  exit 1
fi

team_get() {
  local path="$1"
  shift
  [ "$#" -gt 0 ] || set -- --fail --retry-all-errors
  curl -sSL \
    --connect-timeout 10 \
    --max-time 30 \
    --retry 2 \
    --retry-delay 1 \
    "$@" \
    -H @<(printf 'Authorization: Bearer %s\n' "$NUPHOS_TOKEN") \
    "${base%/}/teams/$team_id/$path"
}

if ! token_response="$(team_get "$token_path" --fail-with-body --retry-connrefused)"; then
  echo "Credential fetch failed:" >&2
  printf '%s\n' "$token_response" >&2
  exit 1
fi

token="$(printf '%s' "$token_response" | python3 -c '
import json, sys
data = json.load(sys.stdin)
print(data["token"])
')"
expires_at="$(printf '%s' "$token_response" | python3 -c '
import json, sys
data = json.load(sys.stdin)
print(data.get("expiresAt", ""))
')"
account_login="$(printf '%s' "$token_response" | python3 -c '
import json, sys
data = json.load(sys.stdin)
print(data.get("accountLogin", ""))
')"

if [ -z "$token" ]; then
  echo "Nuphos backend returned no token" >&2
  exit 1
fi

mkdir -p "$GH_CONFIG_DIR"
chmod 700 "$GH_CONFIG_DIR"
printf '%s' "$token_response" | python3 "$script_dir/write-auth.py" "$GH_CONFIG_DIR"

gh auth setup-git --hostname github.com

echo "GitHub downscoped installation token loaded for $account_login (installation $installation_id), acting as the team App"
echo "Expires at: $expires_at"

printf '%s' "$token_response" | python3 -c '
import json, sys
data = json.load(sys.stdin)
perms = data.get("permissions") or {}
if perms:
    account = data.get("accountLogin", "")
    granted = ", ".join(f"{k}={v}" for k, v in sorted(perms.items()))
    print(f"Session token permissions on {account}: {granted}")
' 2>/dev/null || true
echo
echo "Use \`gh ...\` / \`gh api /repos/...\` for read operations, \`gh repo clone\`, and \`git push\`."
echo "Note: this session token intentionally excludes issues:write and pull_requests:write (MEP-900)."
echo "To create, comment on, or review issues/PRs, call: POST ${base%/}/teams/$team_id/personal-credentials/github/write"
echo "Re-run this script if you get 401."

if [ -n "$for_commit" ]; then
  printf '%s' "$token_response" | python3 -c '
import json, re, sys
author = json.load(sys.stdin).get("commitCoAuthor") or {}
name, email = author.get("name"), author.get("email")
if not isinstance(name, str) or not name.strip() or re.search(r"[\x00-\x1f\x7f<>]", name):
    sys.exit("Missing or invalid Nuphos participant name; stop before committing")
if not isinstance(email, str) or not re.fullmatch(r"[^\s<>@\x00-\x1f\x7f]+@[^\s<>@\x00-\x1f\x7f]+", email):
    sys.exit("Missing or invalid Nuphos participant email; stop before committing")
print(f"Co-authored-by: {name.strip()} <{email}>")
'
  if [ -n "$trailer_repo" ] && [ -n "$trailer_branch" ]; then
    team_get "github-installations/session-trailer?repository=${trailer_repo}&branch=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$trailer_branch")" 2>/dev/null |
      python3 -c 'import json, sys; print(json.load(sys.stdin).get("trailer") or "")' | grep . || true
  fi
fi
