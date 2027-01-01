#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_EVENT_NAME:-} == push && $(uname -s) == Darwin ]] || exit 2
repo=$(cd "$(dirname "$0")/../../.." && pwd)
work=$(mktemp -d "${RUNNER_TEMP:?}/desktop-replay.XXXXXX")
deps="$work/deps"
mkdir "$deps"
stage=startup
started=$(date +%s)
LOCAL_PID=
LOCAL_PORT=
export REPLAY_DEADLINE=$(( (started + 84 * 60) * 1000 ))
trap 'code=$?; if [[ -n $LOCAL_PID ]]; then kill "$LOCAL_PID" 2>/dev/null || true; fi; printf "REPLAY exit %s %s\n" "$stage" "$code"; rm -rf "$work"; exit "$code"' EXIT

log() { printf 'REPLAY stage %s %s\n' "$1" "$(( $(date +%s) - started ))"; }
stage=tools
log "$stage"
(
  if [[ $(node -p 'Number(process.versions.node.split(".")[0])') -lt 24 ]]; then
    npm install --no-audit --no-fund --silent --prefix "$deps/node" node@24
  fi
  npm install --no-audit --no-fund --silent --prefix "$deps/npm" "bun@$(<"$repo/.bun-version")" pnpm@10
  curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz | tar -xz -C "$deps"
  curl -fsSL -o "$deps/rustfs.zip" https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
  unzip -q "$deps/rustfs.zip" -d "$deps/rustfs"
  command -v go >/dev/null || HOMEBREW_NO_AUTO_UPDATE=1 brew install go
) >/dev/null 2>&1
export PATH="$deps/node/node_modules/.bin:$deps/npm/node_modules/.bin:$PATH"
export MONGOD="$deps/mongodb-macos-aarch64-8.0.32/bin/mongod"
if [[ ! -x $MONGOD ]]; then
  MONGOD=$(find "$deps" -type f -name mongod -print -quit)
fi
export RUSTFS
RUSTFS=$(find "$deps/rustfs" -type f -name rustfs -print -quit)
chmod +x "$RUSTFS"

stage=dependencies
log "$stage"
(
  cd "$repo"
  bun install --frozen-lockfile
  (cd apps/backend && bun install --frozen-lockfile)
  (cd apps/desktop && pnpm install --frozen-lockfile)
) >/dev/null 2>&1

stage=runtime
log "$stage"
cd "$repo/apps/desktop"
node local-runtime/prepare.mjs --targets darwin-arm64 --require >/dev/null 2>&1
build/local-runtime/darwin-arm64/skyberga-executor --self-test >/dev/null 2>&1
build/local-runtime/darwin-arm64/cua-driver --version >/dev/null 2>&1
stage=package
log "$stage"
(
  pnpm exec vite build
  pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false
) >/dev/null 2>&1
app=$(find "$PWD/release" -maxdepth 2 -name Mexerica.app -print -quit)
test -n "$app"
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app" >/dev/null 2>&1

sudo rm -rf /Applications/Mexerica.app
sudo ditto "$app" /Applications/Mexerica.app
sudo chown -R "$USER" /Applications/Mexerica.app
app=/Applications/Mexerica.app
echo "PACOTE versao $(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")"
grep -c 'FOCUS_MS\|timeout: 600' "$repo/apps/desktop/electron/main/mexerica/skyberga/driver.ts"
cd "$repo"
stage=conversas
log "$stage"
mkdir -p /tmp/lab; : > /tmp/lab/conversas.log
C=/Applications/Conversas.app/Contents; sudo mkdir -p $C/MacOS; sudo chown -R "$USER" /Applications/Conversas.app
echo 'import Foundation; DistributedNotificationCenter.default().postNotificationName(.init("conversas.reset"), object: nil, userInfo: nil, deliverImmediately: true)' > "$work/reset.swift"
xcrun swiftc "$work/reset.swift" -o /tmp/lab/reset
xcrun swiftc -O "$repo/scripts/e2e/replay/conversas.swift" -o $C/MacOS/Conversas
echo '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test.conversas</string><key>CFBundleExecutable</key><string>Conversas</string><key>CFBundleName</key><string>Conversas</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>' > $C/Info.plist
codesign --force -s - /Applications/Conversas.app
stage=permissions
log "$stage"
for service in kTCCServiceAccessibility kTCCServiceScreenCapture kTCCServiceListenEvent kTCCServicePostEvent; do
  status=0
  sudo sqlite3 '/Library/Application Support/com.apple.TCC/TCC.db' \
    "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) VALUES ('$service', 'computer.mexerica.desktop', 0, 2, 4, 1, 'UNUSED', 0);" >/dev/null 2>"$work/permission" || status=$?
  if (( status > 0 )); then
    category=$(grep -Eio 'database is locked|no such table|no such column|permission denied|operation not permitted|readonly database|unable to open database|not authorized|constraint failed|read-only' "$work/permission" | head -1 || true)
    printf 'REPLAY permissions %s %s %s\n' "$service" "$status" "${category:-unknown}"
    exit "$status"
  fi
done
sudo killall tccd >/dev/null 2>&1 || true

picked=
cd "$repo"
run() {
  local mode=$1 limit=$2 status=0 output report
  output=$(mktemp -d "$work/run.XXXXXX")
  report="$output/report"
  if [[ $mode == free ]]; then
    ln -s "$deps/free/node_modules/.bin/opencode" "$output/opencode"
    printf '%s\n' "$picked" > "$output/replay-model"
  fi
  if [[ $mode == local ]]; then
    printf '%s\n' "$LOCAL_PORT" > "$output/replay-local-port"
  fi
  E2E_ARTIFACTS="$output" node --experimental-strip-types scripts/e2e/replay/run.mjs "$app" "$mode" "$limit" > "$report" 2>&1 &
  local pid=$!
  local emitted=0 count
  while kill -0 "$pid" 2>/dev/null; do
    count=$(wc -l < "$report")
    if (( count > emitted )); then
      tail -n "+$((emitted + 1))" "$report" | grep -E '^REPLAY (ready|interrupted|case_start|case|pause|summary) \{' || true
      emitted=$count
    fi
    sleep 1
  done
  wait "$pid" || status=$?
  tail -n "+$((emitted + 1))" "$report" | grep -E '^REPLAY (ready|interrupted|case_start|case|pause|summary) \{' || true
  return "$status"
}

stage=search
log "$stage"
REPLAY_SEARCH=1 run deterministic 4 || true
stage=done
