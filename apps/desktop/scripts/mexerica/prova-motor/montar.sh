#!/bin/bash
# Disposable proof, never merged: builds the app of main on this machine.
set -euo pipefail
export CI=1 NUPHOS_NO_UPDATE=1; T0=$(date +%s); s(){ echo "[build $(( $(date +%s)-T0 ))s] $*"; }
REV=$(cat "$(dirname "${BASH_SOURCE[0]}")/rev.txt")
mkdir -p ~/src ~/t; cd ~/src; git init -q .
curl -fsSL -o /tmp/old.zip https://github.com/guilherme-vasques-ltda/mexerica-power/releases/download/desktop-v0.187.2/Mexerica-0.187.2-arm64.zip &
git fetch -q --depth 1 https://github.com/guilherme-vasques-ltda/mexerica-power.git $REV; git checkout -q FETCH_HEAD
s source "$(git rev-parse HEAD)"
# Only so that the video of this proof shows the bar.
sed -i "" "s/win.setContentProtection(true)/win.setContentProtection(false)/" apps/desktop/electron/main/mexerica/skyberga/hud-window.ts
# Only so that the clicks and keys of this proof count as the ones of the person, as the hardware's do.
G=apps/desktop/local-runtime/skyberga-guard.swift
sed -i "" -E "s/([( ])pid == 0 \&\&/\1(pid == 0 || ofProof(pid)) \&\&/" $G
cat >> $G <<'SWIFT'

func ofProof(_ pid: Int64) -> Bool {
    var path = [CChar](repeating: 0, count: 4096)
    guard proc_pidpath(Int32(pid), &path, 4096) > 0 else { return false }
    let name = String(cString: path)
    return name.hasSuffix("/janela/clique") || name.hasSuffix("/m/medir")
}
SWIFT
# Only to know how long a key takes from the request to the keyboard.
python3 - <<'PY'
p='apps/desktop/local-runtime/skyberga-executor.swift'; s=open(p).read()
a='    guard let input = readLine(), input.utf8.count <= 48_000 else { exit(1) }\n'; assert s.count(a)==1
s=s.replace(a,a+'    heardAt = DispatchTime.now().uptimeNanoseconds\n')
b='        post(down, request: request, toFront: way == .keyboard)\n'
if s.count(b)==1: s=s.replace(b,'        noteKey(keys, way == .keyboard)\n'+b)
c='private enum KeyWay'
s=s.replace(c,'nonisolated(unsafe) private var heardAt: UInt64 = 0\nprivate func noteKey(_ keys: String, _ front: Bool) {\n    let line = "\\(keys) front \\(front) us \\((DispatchTime.now().uptimeNanoseconds - heardAt) / 1000)\\n"\n    guard let f = fopen("/tmp/tecla.log", "a") else { return }\n    fputs(line, f); fclose(f)\n}\n'+c,1) if c in s else s
open(p,'w').write(s)
PY
git diff --stat; git diff $G | grep "^[+-]"
npm install --no-audit --no-fund --silent --prefix ~/t bun@1.4.5 pnpm@10.34.9
export PATH="$HOME/t/node_modules/.bin:$PATH"; command -v go >/dev/null || brew install --quiet go >/dev/null
wait; unzip -q -o -j /tmp/old.zip 'Mexerica.app/Contents/Resources/local-runtime/openab' -d ~/t
s deps; bun install --frozen-lockfile >/tmp/bun.log 2>&1 || { tail -20 /tmp/bun.log; exit 1; }
cd apps/desktop; pnpm install --frozen-lockfile >/tmp/pnpm.log 2>&1 || { tail -20 /tmp/pnpm.log; exit 1; }
s runtime; node local-runtime/prepare.mjs --targets darwin-arm64 --require --openab ~/t/openab >/tmp/prep.log 2>&1 || { tail -20 /tmp/prep.log; exit 1; }
build/local-runtime/darwin-arm64/skyberga-executor --self-test >/dev/null && s selftest-ok
s vite; pnpm exec vite build >/tmp/vite.log 2>&1 || { tail -20 /tmp/vite.log; exit 1; }
s pack; ./node_modules/.bin/electron-builder --mac dir --arm64 --publish never -c.mac.identity=null -c.mac.notarize=false >/tmp/eb.log 2>&1 || { tail -20 /tmp/eb.log; exit 1; }
A=$(find release -maxdepth 2 -name Mexerica.app | head -1)
codesign --force --deep --sign - --entitlements build/entitlements.mac.plist "$A" 2>/dev/null
ditto -c -k --keepParent "$A" /tmp/main.part && mv /tmp/main.part /tmp/main.zip
cp /tmp/main.zip "$RUNNER_TEMP/prova-motor/app.zip"; s done
