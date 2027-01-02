#!/bin/bash
# Disposable proof, never merged.
set -euo pipefail
export CI=1 NUPHOS_NO_UPDATE=1; T0=$(date +%s); s(){ echo "[build $(( $(date +%s)-T0 ))s] $*"; }
REPO=https://github.com/guilherme-vasques-ltda/mexerica-power
mkdir -p ~/src ~/t; cd ~/src; git init -q .
curl -fsSL -o /tmp/old.zip $REPO/releases/download/desktop-v0.186.1/Mexerica-0.186.1-arm64.zip &
git fetch -q --depth 1 $REPO.git "$GITHUB_SHA"; git checkout -q FETCH_HEAD
s source "$(git rev-parse HEAD)"
npm install --no-audit --no-fund --silent --prefix ~/t bun@1.4.5 pnpm@10.34.9
export PATH="$HOME/t/node_modules/.bin:$PATH"; command -v go >/dev/null || brew install --quiet go >/dev/null
wait; unzip -q -o -j /tmp/old.zip 'Mexerica.app/Contents/Resources/local-runtime/openab' -d ~/t
s deps; bun install --frozen-lockfile >/tmp/bun.log 2>&1 || { tail -20 /tmp/bun.log; exit 1; }
(cd apps/backend && bun install --frozen-lockfile >/tmp/bun-backend.log 2>&1) || { tail -20 /tmp/bun-backend.log; exit 1; }
cd apps/desktop; pnpm install --frozen-lockfile >/tmp/pnpm.log 2>&1 || { tail -20 /tmp/pnpm.log; exit 1; }
s runtime; node local-runtime/prepare.mjs --targets darwin-arm64 --require --openab ~/t/openab >/tmp/prep.log 2>&1 || { tail -30 /tmp/prep.log; exit 1; }
s vite; pnpm exec vite build >/tmp/vite.log 2>&1 || { grep -i -A20 error /tmp/vite.log | head -60; exit 1; }
s pack; ./node_modules/.bin/electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false >/tmp/eb.log 2>&1 || { tail -20 /tmp/eb.log; exit 1; }
A=$(find release -maxdepth 2 -name Mexerica.app | head -1)
ditto "$A" /Applications/Mexerica.app
R=/Applications/Mexerica.app/Contents/Resources/local-runtime
[ -x $R/skyberga-executor ] || { find /Applications/Mexerica.app -name 'skyberga-*'; exit 1; }
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist /Applications/Mexerica.app 2>/dev/null
DB="/Library/Application Support/com.apple.TCC/TCC.db"
for s in Accessibility ScreenCapture ListenEvent PostEvent Microphone SpeechRecognition; do sudo sqlite3 "$DB" "insert or replace into access(service,client,client_type,auth_value,auth_reason,auth_version,flags) values('kTCCService$s','computer.mexerica.desktop',0,2,4,1,0)"; done
for s in Accessibility ScreenCapture ListenEvent PostEvent Microphone SpeechRecognition; do sudo sqlite3 "$HOME/Library/Application Support/com.apple.TCC/TCC.db" "insert or replace into access(service,client,client_type,auth_value,auth_reason,auth_version,flags) values('kTCCService$s','computer.mexerica.desktop',0,2,4,1,0)"; done
sudo killall tccd 2>/dev/null || true; sleep 1
s sound
HOMEBREW_NO_AUTO_UPDATE=1 brew install --quiet --cask blackhole-2ch >/dev/null; HOMEBREW_NO_AUTO_UPDATE=1 brew install --quiet switchaudio-osx >/dev/null
sudo killall coreaudiod; sleep 4; SwitchAudioSource -t input -s "BlackHole 2ch"; SwitchAudioSource -t output -s "BlackHole 2ch"; osascript -e 'set volume output volume 90 input volume 90'
defaults write com.apple.assistant.support "Dictation Enabled" -bool true; defaults write com.apple.HIToolbox AppleDictationAutoEnable -int 1
xcrun swiftc -parse-as-library -target arm64-apple-macosx26.0 ~/src/lab/instalar.swift -o /tmp/instalar && /tmp/instalar
s stores
curl -fsSL https://fastdl.mongodb.org/osx/mongodb-macos-arm64-8.0.4.tgz | tar -xz -C ~/t
export MONGOD=$(find ~/t -name mongod -type f | head -1)
curl -fsSL -o /tmp/rustfs.zip https://github.com/rustfs/rustfs/releases/download/1.0.0/rustfs-macos-aarch64-v1.0.0.zip
mkdir -p ~/t/rustfs && unzip -q -o /tmp/rustfs.zip -d ~/t/rustfs; export RUSTFS=$(find ~/t/rustfs -type f -name rustfs | head -1); chmod +x "$RUSTFS"
sudo xattr -dr com.apple.quarantine "/Applications/Google Chrome.app" || true
defaults write -g AppleLanguages -array pt-BR
cd ~/src; export E2E_ARTIFACTS="$SAIDA" BUSY=0
s proof; node --experimental-strip-types scripts/e2e/sky-yes-proof.mjs || echo "proof ended with $?"
rm -rf "$SAIDA/mongo" "$SAIDA/storage"
s done
