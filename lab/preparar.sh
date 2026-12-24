#!/bin/bash
set -x; R="$PWD"; export LAB_OUT="$1"; RT=$HOME/rt; mkdir -p $RT $HOME/data "$LAB_OUT"; sw_vers
cd apps/desktop
for h in guard capture executor overlay; do P=""; [ $h = capture ] && P=-parse-as-library
 ( xcrun swiftc $P -O -target arm64-apple-macosx14.0 local-runtime/skyberga-$h.swift -o $RT/skyberga-$h 2>/tmp/$h.log; echo "$h rc $?" ) & done
xcrun swiftc -O -target arm64-apple-macosx12.0 local-runtime/computer-use-permission.swift -o $RT/cua-permission 2>/dev/null
curl -fsSL -o /tmp/cua.tgz https://github.com/trycua/cua/releases/download/cua-driver-rs-v0.76.7/cua-driver-rs-0.76.7-darwin-universal.tar.gz && mkdir -p /tmp/cua && tar -xf /tmp/cua.tgz -C /tmp/cua && lipo /tmp/cua/*/cua-driver -thin arm64 -output $RT/cua-driver && codesign --force --sign - $RT/cua-driver
npx -y pnpm@10.34.9 install --frozen-lockfile --ignore-scripts > /tmp/pnpm.log 2>&1; echo "pnpm rc $?"; wait
if [ -n "$LAB_DIAG" ]; then python3 "$R/lab/diag.py" local-runtime/skyberga-executor.swift /tmp/executor-diag.swift && xcrun swiftc -O -target arm64-apple-macosx14.0 /tmp/executor-diag.swift -o $RT/skyberga-executor || { echo "diag executor failed"; exit 1; }; fi
cd $R; xcrun swiftc lab/abrir.swift -o $RT/abrir
xcrun swiftc lab/clicar.swift -o $RT/clicar || exit 1
xcrun swiftc lab/janelas.swift -o $RT/janelas || exit 1
# The bar, exactly as its own branch has it, and the page of the proof that draws it.
BAR=e6f31e7ff4fefa55b0b1b7f593b4229b44508ff5
git fetch -q --depth 1 origin $BAR && git worktree add -q --detach $HOME/barra FETCH_HEAD && [ "$(git -C $HOME/barra rev-parse HEAD)" = "$BAR" ] || { echo "bar branch missing"; exit 1; }
ln -s "$R/apps/desktop/node_modules" $HOME/barra/apps/desktop/node_modules
cp lab/barra/contagem.html lab/barra/contagem.tsx $HOME/barra/apps/desktop/test-fixtures/skyberga/; cp lab/barra/vite.contagem.config.mjs $HOME/barra/apps/desktop/
( cd $HOME/barra/apps/desktop && BARRA_OUT=$HOME/barra-dist node_modules/.bin/vite build --config vite.contagem.config.mjs > /tmp/barra-build.log 2>&1 ) || { tail -40 /tmp/barra-build.log; echo "bar page failed"; exit 1; }
tail -2 /tmp/barra-build.log; git -C $HOME/barra status --short | head -5
pacote() { # name, bundle id, source, hidden
 local A="/Applications/$1.app/Contents"; sudo mkdir -p "$A/MacOS"; sudo chown -R $USER "/Applications/$1.app"; xcrun swiftc "$3" -o "$A/MacOS/$1"
 echo "<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\"><dict><key>CFBundleIdentifier</key><string>$2</string><key>CFBundleExecutable</key><string>$1</string><key>CFBundleName</key><string>$1</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><$4/></dict></plist>" > "$A/Info.plist"
 codesign --force -s - "/Applications/$1.app"; }
pacote Prova computer.mexerica.prova lab/app.swift true
pacote Recados test.prova.recados lab/recados.swift false
pacote Caderno test.prova.caderno lab/caderno.swift false
pacote Barra test.prova.barra lab/barra.swift true
/usr/libexec/PlistBuddy -c "Add :NSAppTransportSecurity:NSAllowsArbitraryLoads bool true" /Applications/Barra.app/Contents/Info.plist && codesign --force -s - /Applications/Barra.app || exit 1
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/Recados.app /Applications/Caderno.app; mdimport /Applications/Recados.app /Applications/Caderno.app
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do for s in Accessibility ScreenCapture PostEvent ListenEvent; do
 sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier) VALUES ('kTCCService$s','computer.mexerica.prova',0,2,4,1,'UNUSED')"; done; done
sudo killall tccd
D=$(xcrun swift -e 'import AppKit; print(CGMainDisplayID(), Int(NSScreen.main?.backingScaleFactor ?? 1))')
cat > /tmp/prova.env <<P
export PATH="$PATH" HOME="$HOME" LAB_REPO="$R" LAB_OUT="$LAB_OUT" LAB_ROOT="$RT" LAB_DATA="$HOME/data" LAB_DISPLAY="${D% *}" LAB_SCALE="${D#* }" LAB_DIAG="$LAB_DIAG" LAB_BAR_DIST="$HOME/barra-dist" LAB_BAR_ART="$HOME/barra/brand/assets/mexeriquinhas"
P
# Pictures are taken from here, outside the app of the proof, when it asks for one.
( set +x; while sleep 0.2; do for f in "$LAB_OUT"/pede-*; do [ -e "$f" ] || continue; n="${f##*/pede-}"; rm -f "$f"; screencapture -x "$LAB_OUT/$n.png"; done; done ) &
FOTOS=$!
cp lab/tudo.sh /tmp/tudo.sh; open /Applications/Prova.app
for i in $(seq 1 130); do sleep 5; grep -q '^## fim' "$LAB_OUT/prova.log" 2>/dev/null && break; done
kill $FOTOS; screencapture -x "$LAB_OUT/fim.png"; cat "$LAB_OUT/prova.log"; grep -q '^saida 0' "$LAB_OUT/prova.log"
