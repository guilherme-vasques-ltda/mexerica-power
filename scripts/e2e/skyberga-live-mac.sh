#!/usr/bin/env bash
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo 'only for a disposable machine' >&2; exit 2; }

out=$1
repo=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
mkdir -p "$out"
export E2E_ARTIFACTS="$out"
step() { echo "== $(date +%T) $*"; }

step tools
if [ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 24 ]; then
  npm install --silent --prefix "$work/node" node@24
  export PATH="$work/node/node_modules/.bin:$PATH"
fi
command -v go >/dev/null || HOMEBREW_NO_AUTO_UPDATE=1 brew install go
npm install --global --silent "bun@$(cat "$repo/.bun-version")" pnpm@10
curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz | tar -xz -C "$work"
export MONGOD="$(echo "$work"/mongodb-*/bin/mongod)"
curl -fsSL -o "$work/rustfs.zip" https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
unzip -q "$work/rustfs.zip" -d "$work/rustfs"
export RUSTFS="$(find "$work/rustfs" -type f -name rustfs | head -1)"
chmod +x "$RUSTFS"
step dependencies
cd "$repo"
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
build/local-runtime/darwin-arm64/skyberga-executor --self-test
pnpm exec vite build
pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false
app=$(find "$PWD/release" -maxdepth 2 -name Mexerica.app | head -1)
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app"

step permissions
ping() {
  node --input-type=module -e 'import { makeKey, post } from "./scripts/e2e/ia-ponte.mjs"; import {existsSync,writeFileSync} from "node:fs"; if(!existsSync("/tmp/ia-mac-key.json")) makeKey((p,s)=>writeFileSync(p,s,{mode:0o600})); await post({op:"mark",name:"setup-stage",data:{at:Date.now(),status:process.argv[1]}})' "$1"
}
cd "$repo"
ping prepared
allow() {
  local db=$1 service=$2 run=$3
  $run sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) VALUES ('$service', 'computer.mexerica.desktop', 0, 2, 4, 1, 'UNUSED', 0);"
}
for service in kTCCServiceAccessibility kTCCServiceScreenCapture kTCCServiceListenEvent kTCCServicePostEvent; do
  status=0
  allow '/Library/Application Support/com.apple.TCC/TCC.db' "$service" sudo 2>"$work/access.err" || status=$?
  if [ "$status" != 0 ]; then
    reason=$(grep -Eio 'database is locked|database table is locked|no such table|no such column|permission denied|operation not permitted|readonly database|unable to open database|not authorized|constraint failed|disk is full|read-only' "$work/access.err" | head -1 || true)
    echo "HOUR permissions $service $status ${reason:-unknown}"
    ping "$service $status ${reason:-unknown}"
    exit "$status"
  fi
done
sudo killall tccd || true
cd "$repo"
step ready
ping permissions-ok
step panel
node --experimental-strip-types scripts/e2e/run-skyberga-ia.ts "$app"
