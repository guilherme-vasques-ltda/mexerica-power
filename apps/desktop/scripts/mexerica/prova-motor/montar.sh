#!/bin/bash
# Disposable proof, never merged: builds the app of main on this machine.
set -euo pipefail
export CI=1 NUPHOS_NO_UPDATE=1; T0=$(date +%s); s(){ echo "[build $(( $(date +%s)-T0 ))s] $*"; }
read -r REV NEXT < "$(dirname "${BASH_SOURCE[0]}")/rev.txt"
mkdir -p ~/src ~/t; cd ~/src; git init -q .
curl -fsSL -o /tmp/old.zip https://github.com/guilherme-vasques-ltda/mexerica-power/releases/download/desktop-v0.186.1/Mexerica-0.186.1-arm64.zip &
git fetch -q --depth 1 https://github.com/guilherme-vasques-ltda/mexerica-power.git $REV; git checkout -q FETCH_HEAD
s source "$(git rev-parse HEAD)"
npm install --no-audit --no-fund --silent --prefix ~/t bun@1.4.5 pnpm@10.34.9
export PATH="$HOME/t/node_modules/.bin:$PATH"; command -v go >/dev/null || brew install --quiet go >/dev/null
wait; unzip -q -o -j /tmp/old.zip 'Mexerica.app/Contents/Resources/local-runtime/openab' -d ~/t
s deps; bun install --frozen-lockfile >/tmp/bun.log 2>&1 || { tail -20 /tmp/bun.log; exit 1; }
cd apps/desktop; pnpm install --frozen-lockfile >/tmp/pnpm.log 2>&1 || { tail -20 /tmp/pnpm.log; exit 1; }
one(){
rm -rf release
s runtime; node local-runtime/prepare.mjs --targets darwin-arm64 --require --openab ~/t/openab >/tmp/prep.log 2>&1 || { tail -20 /tmp/prep.log; exit 1; }
build/local-runtime/darwin-arm64/skyberga-executor --self-test >/dev/null && s selftest-ok
s vite; pnpm exec vite build >/tmp/vite.log 2>&1 || { tail -20 /tmp/vite.log; exit 1; }
s pack; ./node_modules/.bin/electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false >/tmp/eb.log 2>&1 || { tail -20 /tmp/eb.log; exit 1; }
A=$(find release -maxdepth 2 -name Mexerica.app | head -1)
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$A" 2>/dev/null
ditto -c -k --keepParent "$A" /tmp/$1.part && mv /tmp/$1.part /tmp/$1.zip
}
one main
cd ~/src; git fetch -q --depth 1 https://github.com/guilherme-vasques-ltda/mexerica-power.git $NEXT; git checkout -q FETCH_HEAD; cd apps/desktop; s next "$(git rev-parse HEAD)"
one proto
s done
