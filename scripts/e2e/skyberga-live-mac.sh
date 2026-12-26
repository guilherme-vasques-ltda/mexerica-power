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
command -v go || brew install --quiet go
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

step app
# The published app's own openab, since compiling it takes longer than everything else here.
release=desktop-v0.180.0
curl -fsSL -o "$work/app.zip" "https://github.com/guilherme-vasques-ltda/mexerica-power/releases/download/$release/Mexerica-${release#desktop-v}-arm64.zip"
unzip -q -j "$work/app.zip" 'Mexerica.app/Contents/Resources/local-runtime/openab' -d "$work"
node local-runtime/prepare.mjs --targets darwin-arm64 --require --openab "$work/openab"
pnpm exec vite build
pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false
app=$(find "$PWD/release" -maxdepth 2 -name Mexerica.app | head -1)
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app"

step permissions
allow() {
  local db=$1 service=$2 run=$3
  $run sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) VALUES ('$service', 'computer.mexerica.desktop', 0, 2, 4, 1, 'UNUSED', 0);"
}
for service in kTCCServiceAccessibility kTCCServiceScreenCapture kTCCServiceListenEvent kTCCServicePostEvent; do
  allow '/Library/Application Support/com.apple.TCC/TCC.db' "$service" sudo
done
sudo killall tccd || true

step scenario
cd "$work/tree"
for attempt in {1..24}; do
  load=$(sysctl -n vm.loadavg | cut -d' ' -f2)
  if [ "${load%%.*}" -lt 6 ]; then break; fi
  if [ $((attempt % 6)) = 1 ]; then echo "== $(date +%T) staging load $load"; fi
  sleep 10
done
status=0
node --experimental-strip-types scripts/e2e/run-skyberga-panel.ts "$app" || status=$?
grep -hEo 'TIMING [a-zA-Z0-9. ,:=_/-]+' "$E2E_ARTIFACTS"/app*.log || true
if [ "$status" != 0 ]; then
  grep -Eio 'tapLost|watchdog|signal 9|killed|ESRCH|EACCES|denied|not permitted|driver_error|timed out|timeout|abnormal termination|executor|termination reason' "$E2E_ARTIFACTS"/app*.log | cut -d: -f2 | sort | uniq -c || true
  find "$HOME/Library/Logs/DiagnosticReports" -maxdepth 1 -name '*.ips' -exec basename {} \; | cut -d- -f1 | sort | uniq -c
  exit 1
fi
