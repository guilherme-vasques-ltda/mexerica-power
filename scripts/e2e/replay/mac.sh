#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_EVENT_NAME:-} == workflow_dispatch && $(uname -s) == Darwin ]] || exit 2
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

# The 42 rows run without a model: nothing is probed or installed for one.
picked=
if [[ ${1:-} != baseline42 && ${1:-} != cold20 && ${1:-} != finder ]]; then
stage=free_probe
log "$stage"
picked=
for model in deepseek-v4.1-flash-free big-pickle; do
  status=$(env -i PATH=/usr/bin:/bin /usr/bin/curl -s --max-time 12 -o /dev/null -w '%{http_code}' \
    -H 'Content-Type: application/json' \
    -d "{\"model\":\"$model\",\"messages\":[{\"role\":\"user\",\"content\":\"Return 37 only.\"}],\"max_tokens\":16}" \
    https://opencode.ai/zen/v1/chat/completions || true)
  printf 'REPLAY free_probe %s %s\n' "$model" "${status:-000}"
done
if npm install --no-audit --no-fund --silent --prefix "$deps/free" opencode-ai@1.19.5 >/dev/null 2>&1; then
  node "$repo/scripts/e2e/replay/cli-probe.mjs" "$deps/free/node_modules/.bin/opencode" "$work" > "$work/cli-probe"
  while IFS= read -r line; do printf 'REPLAY cli_probe %s\n' "$line"; done < "$work/cli-probe"
  picked=$(node -e 'console.log(require("node:fs").readFileSync(0,"utf8").trim().split("\n").filter(Boolean).map(JSON.parse).find((x)=>x.ok)?.model ?? "")' < "$work/cli-probe")
else
  printf 'REPLAY cli_probe %s\n' '{"install":false}'
fi

fi

# A TextEdit ended between rows must not bring its document or its sheet back.
defaults write com.apple.TextEdit NSQuitAlwaysKeepsWindows -bool false
defaults write com.apple.TextEdit ApplePersistenceIgnoreState -bool true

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

if [[ ${1:-} == finder ]]; then
  stage=finder
  log "$stage"
  REPLAY_FINDER=1 run deterministic 4 || true
  stage=done
  exit 0
fi

if [[ ${1:-} == cold20 ]]; then
  # A Safari ended between rows must not bring its tabs back.
  defaults write -g NSQuitAlwaysKeepsWindows -bool false
  defaults write -g ApplePersistenceIgnoreState -bool true
  stage=cold
  log "$stage"
  REPLAY_COLD=1 run deterministic 20
  stage=done
  exit 0
fi

mode=deterministic
stage=pilot
log "$stage"
if [[ -n $picked ]] && run free 4; then
  mode=free
elif [[ ${1:-} == models-only ]]; then
  stage=local_compute
  log "$stage"
  . "$repo/scripts/e2e/replay/llama.sh"
  start_local_model "$work/local" >/dev/null 2>&1
  stage=local_pilot
  log "$stage"
  run local 1
  stage=done
  exit 0
else
  run deterministic 4
fi
if [[ ${1:-} == models-only ]]; then
  stage=done
  exit 0
fi
stage=baseline
log "$stage"
run "$mode" 42
stage=done
