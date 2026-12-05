#!/usr/bin/env bash
set -euo pipefail
usage() {
  echo 'Usage: catalog.sh <teamId> list | services <name> | search <connectionId> <query> | detail <connectionId> <ACTION> | execute <connectionId> <ACTION> < arguments.json' >&2
  exit 2
}
[[ "$#" -ge 2 && "$1" =~ ^[a-fA-F0-9]{24}$ ]] || usage
team="$1"
command="$2"
id_ok() { [[ "$1" =~ ^[a-fA-F0-9]{24}$ ]]; }
action_ok() { [[ "$1" =~ ^[A-Z0-9_]{1,120}$ ]]; }
case "$command" in
  list) [[ "$#" -eq 2 ]] || usage ;;
  services) [[ "$#" -eq 3 && -n "$3" && "${#3}" -le 120 ]] || usage ;;
  search) [[ "$#" -eq 4 ]] && id_ok "$3" || usage ;;
  detail|execute) [[ "$#" -eq 4 ]] && id_ok "$3" && action_ok "$4" || usage ;;
  *) usage ;;
esac
base="${NUPHOS_BACKEND_URL:-${NUPHOS_API_URL:-}}"
if [[ -z "$base" ]]; then
  echo 'Set NUPHOS_BACKEND_URL or NUPHOS_API_URL to use catalog connections.' >&2
  exit 1
fi
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$script_dir/../../_runtime/scripts/nuphos-token.sh"
auth_token="$(nuphos_token)"
root="${base%/}/teams/$team/composio-catalog-actions"
call() {
  local out status
  out=$(mktemp)
  status=$(curl -sS --max-time 120 -o "$out" -w '%{http_code}' \
    -H @<(printf 'Authorization: Bearer %s\n' "$auth_token") \
    -H 'Content-Type: application/json' "$@") || { rm -f "$out"; exit 1; }
  if [[ "$command" == services && ! "$status" =~ ^2 ]]; then
    if [[ "$status" == 404 ]] ||
      { [[ "$status" == 403 ]] && grep -q '"conversation_api_forbidden"' "$out"; }; then
      rm -f "$out"
      echo 'Connecting from the chat is not available here. Tell the person to connect it in Mexerica Plugins in the Mexerica app; never ask for a key in the chat.' >&2
      exit 3
    fi
    rm -f "$out"
    echo 'Mexerica Plugins could not be searched right now. Tell the person and try again later; never ask for a key in the chat.' >&2
    exit 1
  fi
  if { [[ "$status" == 404 ]] && grep -q '"route_not_found"' "$out"; } ||
    { [[ "$status" == 403 ]] && grep -q '"conversation_api_forbidden"' "$out"; }; then
    rm -f "$out"
    echo 'This server does not offer catalog connections. Stop and tell the person; do not try another way.' >&2
    exit 3
  fi
  cat "$out"
  printf '\n'
  if [[ "$status" =~ ^2 && "$command" == execute ]] &&
    ! python3 -c 'import json, sys; sys.exit(0 if json.load(open(sys.argv[1])).get("successful") is True else 1)' "$out" 2>/dev/null; then
    status=failed
  fi
  rm -f "$out"
  [[ "$status" =~ ^2 ]] || exit 1
}
case "$command" in
  list) call "$root/connections" ;;
  services) call --get --data-urlencode "q=$3" "$root/services" ;;
  search)
    python3 -c 'import json, sys; print(json.dumps({"connection": sys.argv[1], "query": sys.argv[2]}))' "$3" "$4" |
      call --data-binary @- "$root/search" ;;
  detail) call "$root/actions/$4?connection=$3" ;;
  execute)
    python3 -c 'import json, sys; print(json.dumps({"connection": sys.argv[1], "action": sys.argv[2], "arguments": json.load(sys.stdin)}))' "$3" "$4" |
      call --data-binary @- "$root/execute" ;;
esac
