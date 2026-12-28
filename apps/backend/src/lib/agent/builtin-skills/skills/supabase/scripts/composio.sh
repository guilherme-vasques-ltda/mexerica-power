#!/usr/bin/env bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
set -euo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
exec bash "$script_dir/../../_runtime/scripts/composio-connector.sh" Supabase "$@"
