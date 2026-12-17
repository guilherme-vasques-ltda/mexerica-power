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
                  GET /teams/<teamId>/github-installations), or \`personal\` for the
                  conversation owner's own GitHub account when this conversation
                  selected it (no team installation needed)

  --for-commit    Require and print the current Nuphos participant co-author trailer.
                  With --repo and --branch, also print this session's sealed trailer for
                  commits on that branch, which links its PR to the session when opened.
  --team          Use the team's App identity even when the turn's member connected
                  a Personal Credential (their own GitHub account is the default).

Environment:
  GH_CONFIG_DIR     Optional. Defaults to \$XDG_CONFIG_HOME/gh or \$HOME/.config/gh.
  GIT_CONFIG_GLOBAL Optional. Respected by git when supplied.
  GITHUB_CONNECTION_ID Optional, with \`personal\`. The connectionId of the account
                    to use when the member connected several GitHub accounts.
  NUPHOS_TOKEN       Required. Already exported in the Nuphos agent sandbox.
  NUPHOS_BACKEND_URL Required. Base URL of the Nuphos backend API.

Mints a fresh GitHub App installation token (≤1 h) and configures \`gh\`
auth so any subsequent tool call can run \`gh\` / \`gh api\` without
worrying about env vars. Installs \`gh\` first if it isn't on PATH.

For raw curl in another shell, retrieve the token with: \`gh auth token\`.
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

if [ "$installation_id" = personal ]; then
  token_path="personal-credentials/github/token"
  # With several connected accounts, GITHUB_CONNECTION_ID names the one for this call.
  [ -z "${GITHUB_CONNECTION_ID:-}" ] || token_path="${token_path}?connectionId=${GITHUB_CONNECTION_ID}"
elif [[ "$installation_id" =~ ^[1-9][0-9]*$ ]]; then
  token_path="github-installations/$installation_id/token$identity_query"
else
  echo "invalid installationId: expected a numeric GitHub App installation id, got '$installation_id'" >&2
  exit 1
fi

if [ -z "${NUPHOS_TOKEN:-}" ]; then
  echo "NUPHOS_TOKEN is not set in this sandbox" >&2
  exit 1
fi


base="${NUPHOS_BACKEND_URL:?NUPHOS_BACKEND_URL is not set}"

# Always purge any previously persisted github.com token before calling backend (MEP-900).
umask 077
export GH_CONFIG_DIR="${GH_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/gh}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 "$script_dir/write-auth.py" --purge "$GH_CONFIG_DIR"

echo "Raw GitHub write bearer tokens are never persisted in the runtime (MEP-900)." >&2
echo "Use the server-side proxy instead: POST ${base%/}/teams/$team_id/personal-credentials/github/write" >&2
exit 1
