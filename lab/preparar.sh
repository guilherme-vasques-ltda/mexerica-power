#!/bin/bash
set -e
test "$GITHUB_ACTIONS" = true && test "$RUNNER_ENVIRONMENT" = github-hosted && test "$RUNNER_OS" = macOS || exit 1
test "$GITHUB_REPOSITORY" = guilherme-vasques-ltda/mexerica-power || exit 1
R="$PWD"; export LAB_OUT="$1"; RT=$HOME/rt; mkdir -p "$RT" "$HOME/data" "$LAB_OUT"
test "$LAB_OUT" = "$RUNNER_TEMP/prova-motor" || exit 1
sw_vers
cd apps/desktop
for helper in guard capture executor overlay; do
  args=""
  [ "$helper" != capture ] || args=-parse-as-library
  (xcrun swiftc $args -O -target arm64-apple-macosx14.0 local-runtime/skyberga-$helper.swift -o "$RT/skyberga-$helper" >/tmp/compile-$helper.log 2>&1 && echo "$helper built") &
done
xcrun swiftc -O -target arm64-apple-macosx12.0 local-runtime/computer-use-permission.swift -o $RT/cua-permission 2>/dev/null
xcrun swiftc -O -target arm64-apple-macosx14.0 local-runtime/mac-screen-host.swift -o "$RT/mac-screen-host" >/tmp/compile-screen.log 2>&1 || { grep 'error:' /tmp/compile-screen.log | head -12; exit 1; }
curl -fsSL -o /tmp/cua.tgz https://github.com/trycua/cua/releases/download/cua-driver-rs-v0.76.7/cua-driver-rs-0.76.7-darwin-universal.tar.gz && mkdir -p /tmp/cua && tar -xf /tmp/cua.tgz -C /tmp/cua && lipo /tmp/cua/*/cua-driver -thin arm64 -output $RT/cua-driver && codesign --force --sign - $RT/cua-driver
npx -y pnpm@10.34.9 install --frozen-lockfile --ignore-scripts >/tmp/install.log 2>&1 || { grep -E 'ERR_PNPM' /tmp/install.log | cut -d' ' -f1; exit 1; }
wait
for helper in guard capture executor overlay; do
  test -x "$RT/skyberga-$helper" || { grep 'error:' /tmp/compile-$helper.log | head -12; exit 1; }
done
node node_modules/electron/install.js >/tmp/electron.log 2>&1 || { echo "electron installation failed"; exit 1; }
desktop=$(node -p "require('electron')")
test -x "$desktop" || exit 1
cd "$R"
RAYON_NUM_THREADS=2 node lab/build.mjs "$R" "$HOME/mesa" > /tmp/mesa.log 2>&1 || { grep -E '(error |ERROR|Error:|not found|Missing export|failed)' /tmp/mesa.log | cut -c1-210 | head -18; exit 1; }
grep -E 'modules|HEAD|assembled' /tmp/mesa.log
for item in driver input-guard overlay-host step-work session-controller host-ipc steps-tool; do grep -q "/skyberga/$item.ts" "$HOME/mesa/dist-electron/main.mjs" || { echo "missing $item"; exit 1; }; done
if grep -q 'smoke.ts' "$HOME/mesa/dist-electron/main.mjs"; then exit 1; fi
base=4225e94d74e03a23171afdae91e9c97836a0cd05
old="$HOME/control"
git fetch --depth=1 -q origin "$base"
git worktree add -q --detach "$old" FETCH_HEAD
test "$(git -C "$old" rev-parse HEAD)" = "$base"
git diff --quiet "$base" HEAD -- apps/desktop/{package.json,pnpm-lock.yaml,local-runtime/mac-screen-host.swift,local-runtime/computer-use-permission.swift} apps/backend/package.json || exit 1
for dir in . apps/backend apps/desktop; do
  if [ -d "$R/$dir/node_modules" ]; then ln -s "$R/$dir/node_modules" "$old/$dir/node_modules"; fi
done
mkdir -p "$HOME/control-rt"
for helper in guard capture executor overlay; do
  args=""
  [ "$helper" != capture ] || args=-parse-as-library
  (xcrun swiftc $args -O -target arm64-apple-macosx14.0 "$old/apps/desktop/local-runtime/skyberga-$helper.swift" -o "$HOME/control-rt/skyberga-$helper" >/tmp/control-$helper.log 2>&1 && echo "control $helper built") &
done
for helper in mac-screen-host cua-permission cua-driver; do cp "$RT/$helper" "$HOME/control-rt/$helper"; done
RAYON_NUM_THREADS=2 node lab/build.mjs "$old" "$HOME/baseline" >/tmp/control.log 2>&1 || { grep -E 'error |Error:|ERROR|not found' /tmp/control.log |cut -c1-193|head -16; exit 1; }
wait
for helper in guard capture executor overlay; do
  test -x "$HOME/control-rt/skyberga-$helper" || { grep 'error:' /tmp/control-$helper.log |head -10;exit 1; }
done
grep -E 'modules|HEAD|assembled' /tmp/control.log
if grep -q 'smoke.ts' "$HOME/baseline/dist-electron/main.mjs"; then exit 1; fi
cp lab/asr.cjs "$RT/skyberga-asr"
chmod +x "$RT/skyberga-asr"
cd $R; xcrun swiftc lab/abrir.swift -o $RT/abrir
xcrun swiftc lab/clicar.swift -o $RT/clicar || exit 1
pacote() { # name, bundle id, source, hidden
 local A="/Applications/$1.app/Contents"; sudo mkdir -p "$A/MacOS"; sudo chown -R $USER "/Applications/$1.app"; xcrun swiftc "$3" -o "$A/MacOS/$1"
 echo "<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\"><dict><key>CFBundleIdentifier</key><string>$2</string><key>CFBundleExecutable</key><string>$1</string><key>CFBundleName</key><string>$1</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><$4/></dict></plist>" > "$A/Info.plist"
 codesign --force -s - "/Applications/$1.app"; }
pacote Prova computer.mexerica.prova lab/app.swift true
pacote Recados test.prova.recados lab/recados.swift false
pacote Caderno test.prova.caderno lab/caderno.swift false
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/Recados.app /Applications/Caderno.app; mdimport /Applications/Recados.app /Applications/Caderno.app
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do for s in Accessibility ScreenCapture PostEvent ListenEvent; do
 sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier) VALUES ('kTCCService$s','computer.mexerica.prova',0,2,4,1,'UNUSED')"; done; done
sudo killall tccd
cat > /tmp/prova.env <<P
export PATH="$PATH" HOME="$HOME" LAB_REPO="$R" LAB_OUT="$LAB_OUT" LAB_ROOT="$RT" LAB_DATA="$HOME/data" LAB_EXEC="$desktop"
export LAB_ORDER="$((GITHUB_RUN_NUMBER%2))"
P
cp lab/tudo.sh /tmp/tudo.sh
open /Applications/Prova.app
for i in $(seq 1 312); do sleep 5; grep -q '^## fim' "$LAB_OUT/prova.log" 2>/dev/null && break; done
grep -E '^(app [0-9]+ (trial|failure|site opened)|product |control |stage |saida |##)' "$LAB_OUT/prova.log" | head -160
grep -q '^saida 0' "$LAB_OUT/prova.log"
