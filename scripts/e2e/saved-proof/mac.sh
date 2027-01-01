#!/usr/bin/env bash
# Disposable proof, never merged: saved requests of Skyberga on a free GitHub Mac.
set -euo pipefail
umask 077
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_EVENT_NAME:-} == workflow_dispatch && $(uname -s) == Darwin ]] || exit 2
repo=$(cd "$(dirname "$0")/../../.." && pwd)
work=$(mktemp -d "${RUNNER_TEMP:?}/saved-proof.XXXXXX")
deps="$work/deps"; mkdir "$deps"
stage=startup; started=$(date +%s)
trap 'code=$?; printf "PROOF exit %s %s\n" "$stage" "$code"; [[ $code == 0 ]] || tail -c 6000 "$work/quiet.log" || true; exit "$code"' EXIT
log() { stage=$1; printf 'PROOF stage %s %s\n' "$1" "$(( $(date +%s) - started ))"; }
quiet() { "$@" >>"$work/quiet.log" 2>&1; }

log tools
export HOMEBREW_NO_AUTO_UPDATE=1
quiet npm install --no-audit --no-fund --silent --prefix "$deps/node" node@24
quiet npm install --no-audit --no-fund --silent --prefix "$deps/npm" "bun@$(<"$repo/.bun-version")" pnpm@10
curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.32.tgz | tar -xz -C "$deps"
curl -fsSL -o "$deps/rustfs.zip" https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
quiet unzip -q "$deps/rustfs.zip" -d "$deps/rustfs"
command -v go >/dev/null || quiet brew install go
export PATH="$deps/node/node_modules/.bin:$deps/npm/node_modules/.bin:$PATH"
MONGOD=$(find "$deps" -type f -name mongod -print -quit); RUSTFS=$(find "$deps/rustfs" -type f -name rustfs -print -quit)
chmod +x "$RUSTFS"; export MONGOD RUSTFS

log dependencies
cd "$repo"
quiet bun install --frozen-lockfile
(cd apps/backend && quiet bun install --frozen-lockfile)
(cd apps/desktop && quiet pnpm install --frozen-lockfile)

log runtime
cd "$repo/apps/desktop"
quiet node local-runtime/prepare.mjs --targets darwin-arm64 --require
quiet build/local-runtime/darwin-arm64/skyberga-executor --self-test

log package
quiet pnpm exec vite build
quiet pnpm exec electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false
app=$(find "$PWD/release" -maxdepth 2 -name Mexerica.app -print -quit); test -n "$app"
quiet codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$app"

log permissions
for service in Accessibility ScreenCapture ListenEvent PostEvent; do
  sudo sqlite3 '/Library/Application Support/com.apple.TCC/TCC.db' \
    "INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, flags) VALUES ('kTCCService$service', 'computer.mexerica.desktop', 0, 2, 4, 1, 0);"
done
sudo killall tccd >/dev/null 2>&1 || true
printf '127.0.0.1 ficha.test\n' | sudo tee -a /etc/hosts >/dev/null
defaults write -g AppleLanguages '("pt-BR")'
defaults write -g AppleLocale pt_BR
defaults write -g NSQuitAlwaysKeepsWindows -bool false
defaults write -g ApplePersistenceIgnoreState -bool true
defaults write com.apple.TextEdit NSShowAppCentricOpenPanelInsteadOfUntitledFile -bool false
killall Finder Dock SystemUIServer cfprefsd >/dev/null 2>&1 || true

log proof
cd "$repo"
export E2E_ARTIFACTS="$work/run"; mkdir -p "$E2E_ARTIFACTS"
node --experimental-strip-types scripts/e2e/saved-proof/run.mjs "$app"
log done
