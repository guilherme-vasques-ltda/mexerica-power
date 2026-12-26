#!/usr/bin/env bash
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo 'only for a disposable machine' >&2; exit 2; }

out=$1
repo=$(cd "$(dirname "$0")/../.." && pwd)
work="$(mktemp -d /tmp/mx.XXXXXX)/panel.noindex"
mkdir -p "$work"
export TMPDIR="$work"
mkdir -p "$out"
export E2E_ARTIFACTS="$work/results"
mkdir -p "$E2E_ARTIFACTS"
trap 'find "$E2E_ARTIFACTS" -maxdepth 1 -name "*.png" -exec cp {} "$out/" \;' EXIT
step() { echo "== $(date +%T) $*"; }

step tools
npm install --global --silent "bun@$(cat "$repo/.bun-version")" pnpm@10
curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz | tar -xz -C "$work"
export MONGOD="$(echo "$work"/mongodb-*/bin/mongod)"
curl -fsSL -o "$work/rustfs.zip" https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
unzip -q "$work/rustfs.zip" -d "$work/rustfs"
export RUSTFS="$(find "$work/rustfs" -type f -name rustfs | head -1)"
chmod +x "$RUSTFS"
step dependencies
git worktree add --quiet --detach "$work/tree" HEAD
cd "$work/tree"
bun install --frozen-lockfile
(cd apps/backend && bun install --frozen-lockfile)
cd apps/desktop
pnpm install --frozen-lockfile

step signed-package
app="$work/Mexerica.app"
cd "$repo"
git fetch -q --depth=1 origin 938c5e299189f62b46953bda2933c35393863c22
node --input-type=module - "$work/app.zip" <<'JS'
import { spawnSync,execFileSync } from 'node:child_process'
const manifest = JSON.parse(execFileSync('git',['show','FETCH_HEAD:apps/desktop/scripts/mexerica/prova-motor/pacote.json'], {encoding:'utf8'}))
if(manifest.servidor !== '1f6b924831937c454da61e5e98328f3717038910') process.exit(1)
const download = spawnSync('curl',['--silent','--fail','--location','--retry','2','--max-time','180','-o',process.argv[2],manifest.mac.url], {stdio:'ignore'})
if(download.status!==0) throw Error('Package download failed')
JS
echo "5f531621dc1ac5ffcf785b723fc2f257ba56f48d0c45f510be9f4f60f36b3df1  $work/app.zip" | shasum -a 256 -c -
ditto -x -k "$work/app.zip" "$work"
codesign --verify --deep --strict "$app"
spctl --assess -t execute "$app"
echo 'PACKAGE hash, signature and Gatekeeper OK'
test "$(git rev-parse HEAD:apps/backend)" = 4ce842b877744cb1f2d85300c5d0d53251c7c51d
echo "SERVER 1f6b924831937c454da61e5e98328f3717038910 (tree verified)"
cd "$work/tree"
mkdir -p apps/desktop/build/local-runtime
ditto "$app/Contents/Resources/local-runtime" apps/desktop/build/local-runtime/darwin-arm64
test -f apps/desktop/build/local-runtime/darwin-arm64/manifest.json
step permissions
codesign -dr - "$app" 2>&1 | grep '^designated => ' | cut -c15- | csreq -r- -b "$work/req.bin"
req=$(xxd -p "$work/req.bin" | tr -d '\n')
allow() {
  local db=$1 service=$2 run=$3
  $run sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, csreq, indirect_object_identifier, flags) VALUES ('$service', 'computer.mexerica.desktop', 0, 2, 4, 1, X'$req', 'UNUSED', 0);"
}
for service in kTCCServiceAccessibility kTCCServiceScreenCapture kTCCServiceListenEvent kTCCServicePostEvent; do
  allow '/Library/Application Support/com.apple.TCC/TCC.db' "$service" sudo
done
sudo killall tccd || true

step scenario
cd "$work/tree"
for attempt in {1..60}; do
  load=$(sysctl -n vm.loadavg | cut -d' ' -f2)
  if [ "${load%%.*}" -lt 6 ]; then break; fi
  if [ $((attempt % 6)) = 1 ]; then echo "== $(date +%T) staging load $load"; fi
  sleep 10
done
node --experimental-strip-types scripts/e2e/run-skyberga-panel.ts "$app" || {
  grep -Eio 'tapLost|watchdog|signal 9|killed|ESRCH|EACCES|denied|not permitted|driver_error|timed out|timeout|abnormal termination|executor|termination reason' "$E2E_ARTIFACTS"/app*.log | cut -d: -f2 | sort | uniq -c || true
  find "$HOME/Library/Logs/DiagnosticReports" -maxdepth 1 -name '*.ips' -exec basename {} \; | cut -d- -f1 | sort | uniq -c
  exit 1
}
