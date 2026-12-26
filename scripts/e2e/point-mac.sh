#!/usr/bin/env bash
# Makes a disposable Mac ready for run-skyberga-live.ts and runs it: a virtual microphone, the
# permissions a person gives once, a stand-in for the provider and the packaged app, unsigned by any
# certificate. It changes this Mac's privacy settings: never run it on one a person uses.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo 'only for a disposable machine' >&2; exit 2; }

out=$1
repo=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
mkdir -p "$out"
export E2E_ARTIFACTS="$out" LIVE_STUB_LOG="$out/provider.jsonl" LIVE_STUB_CA="" ENTRADA="$work/entrada"
step() { echo "== $(date +%T) $*"; }

step tools
npm install --global --silent "bun@$(cat "$repo/.bun-version")" pnpm@10
curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz | tar -xz -C "$work"
export MONGOD="$(echo "$work"/mongodb-*/bin/mongod)"
curl -fsSL -o "$work/rustfs.zip" https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
unzip -q "$work/rustfs.zip" -d "$work/rustfs"
export RUSTFS="$(find "$work/rustfs" -type f -name rustfs | head -1)"
chmod +x "$RUSTFS"
brew install --quiet --cask blackhole-2ch
brew install --quiet switchaudio-osx go
sudo killall coreaudiod || true
sleep 3
SwitchAudioSource -t input -s 'BlackHole 2ch'
SwitchAudioSource -a -t output; SwitchAudioSource -c -t output
defaults write com.apple.assistant.support "Dictation Enabled" -bool true
defaults write com.apple.assistant.support "Assistant Enabled" -bool true
defaults write com.apple.HIToolbox AppleDictationAutoEnable -int 1
defaults write com.apple.speech.recognition.AppleSpeechRecognition.prefs DictationIMMasterDictationEnabled -bool true
killall cfprefsd || true
swiftc -O "$repo/scripts/e2e/entrada.swift" -o "$ENTRADA"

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
executor=$(find build/local-runtime -name skyberga-executor -type f | head -1)
"$executor" --self-test
pacote="$repo/apps/desktop/scripts/mexerica/prova-motor/pacote.json"
if [ -f "$pacote" ]; then
  # The final signed package, as published: { "mac": { "url", "sha256" } }.
  curl -fsSL --retry 3 -o "$work/final.zip" "$(node -p "require('$pacote').mac.url")"
  echo "$(node -p "require('$pacote').mac.sha256")  $work/final.zip" | shasum -a 256 -c
  ditto -x -k "$work/final.zip" /Applications
  app=/Applications/Mexerica.app
  spctl -a -vv "$app" || true
else
  pnpm exec vite build
  pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false
  app=$(find "$PWD/release" -maxdepth 2 -name Mexerica.app | head -1)
  codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app"
fi

step permissions
allow() {
  local db=$1 service=$2 run=$3
  $run sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) VALUES ('$service', 'computer.mexerica.desktop', 0, 2, 4, 1, 'UNUSED', 0);"
}
allow "$HOME/Library/Application Support/com.apple.TCC/TCC.db" kTCCServiceMicrophone ''
allow "$HOME/Library/Application Support/com.apple.TCC/TCC.db" kTCCServiceSpeechRecognition ''
for service in kTCCServiceAccessibility kTCCServiceScreenCapture kTCCServiceListenEvent kTCCServicePostEvent; do
  allow '/Library/Application Support/com.apple.TCC/TCC.db' "$service" sudo
done
sudo killall tccd || true

step scenario
cd "$repo"
node --experimental-strip-types scripts/e2e/run-skyberga-point.ts "$app"
