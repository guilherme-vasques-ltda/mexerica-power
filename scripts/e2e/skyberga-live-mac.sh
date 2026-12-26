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
export E2E_ARTIFACTS="$out" LIVE_STUB_LOG="$out/provider.jsonl" LIVE_STUB_CA="$work/ca.pem" LIVE_VOICE='Hello Skyberga, please tell me what is on my screen right now.'
step() { echo "== $(date +%T) $*"; }

step tools
npm install --global --silent "bun@$(cat "$repo/.bun-version")" pnpm@10
curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz | tar -xz -C "$work"
export MONGOD="$(echo "$work"/mongodb-*/bin/mongod)"
curl -fsSL -o "$work/rustfs.zip" https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
unzip -q "$work/rustfs.zip" -d "$work/rustfs"
export RUSTFS="$(find "$work/rustfs" -type f -name rustfs | head -1)"
chmod +x "$RUSTFS"
brew install --quiet --cask blackhole-2ch blackhole-16ch
brew install --quiet switchaudio-osx go
sudo killall coreaudiod || true
sleep 3
SwitchAudioSource -t input -s 'BlackHole 2ch'
SwitchAudioSource -t output -s 'BlackHole 16ch'
SwitchAudioSource -a

step provider
name=generativelanguage.googleapis.com
other=api.openai.com
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=Mexerica E2E' -keyout "$work/ca.key" -out "$LIVE_STUB_CA"
openssl req -newkey rsa:2048 -nodes -subj "/CN=$name" -keyout "$work/key.pem" -out "$work/cert.csr"
printf 'subjectAltName=DNS:%s,DNS:%s\nextendedKeyUsage=serverAuth\n' "$name" "$other" > "$work/cert.ext"
openssl x509 -req -days 2 -in "$work/cert.csr" -CA "$LIVE_STUB_CA" -CAkey "$work/ca.key" -CAcreateserial \
  -extfile "$work/cert.ext" -out "$work/cert.pem"
# The app asks with Chromium, which trusts what this Mac trusts, and listens with Node.
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "$LIVE_STUB_CA"
echo "127.0.0.1 $name $other" | sudo tee -a /etc/hosts > /dev/null
touch "$LIVE_STUB_LOG"
sudo "$(command -v bun)" "$repo/scripts/e2e/live-provider-stub.ts" "$work/cert.pem" "$work/key.pem" "$LIVE_STUB_LOG" > "$out/provider.log" 2>&1 &
sleep 2
curl -fsS --cacert "$LIVE_STUB_CA" -X POST "https://$name/v1beta/auth_tokens" > /dev/null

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
pnpm exec vite build
pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false
app=$(find "$PWD/release" -maxdepth 2 -name Mexerica.app | head -1)
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app"

step permissions
allow() {
  local db=$1 service=$2 run=$3
  $run sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) VALUES ('$service', 'computer.mexerica.desktop', 0, 2, 4, 1, 'UNUSED', 0);"
}
allow "$HOME/Library/Application Support/com.apple.TCC/TCC.db" kTCCServiceMicrophone ''
for service in kTCCServiceAccessibility kTCCServiceScreenCapture kTCCServiceListenEvent kTCCServicePostEvent; do
  allow '/Library/Application Support/com.apple.TCC/TCC.db' "$service" sudo
done
sudo killall tccd || true

step scenario
cd "$repo"
sudo xattr -dr com.apple.quarantine '/Applications/Google Chrome.app' || true
mkdir -p "$HOME/Library/Application Support/Google/Chrome" && touch "$HOME/Library/Application Support/Google/Chrome/First Run"
node --experimental-strip-types scripts/e2e/run-skyberga-panel.ts "$app"
