#!/usr/bin/env bash
set -euo pipefail

# The body of a skill's team API script: team-api.sh <script name> <team resource> "$@"
script=$1
collection=$2
shift 2
if [[ $# -lt 2 || $# -gt 4 ]]; then
  printf 'usage: %s TEAM_ID METHOD [RESOURCE_PATH] [JSON_OR_@FILE]\n' "$script" >&2
  exit 2
fi

team_id=$1
method=$2
resource=${3-}
body=${4-}
# A bare query ("?key=value") stays on the collection path.
[[ -z "$resource" || "$resource" == /* || "$resource" == \?* ]] || resource="/$resource"

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
args=("$method" "/teams/$team_id/$collection$resource")
[[ -z "$body" ]] || args+=("$body")
exec bash "$script_dir/nuphos-api.sh" "${args[@]}"
