#!/bin/bash
set -x; R="$PWD"; export LAB_OUT="$1"; RT=$HOME/rt; mkdir -p $RT $HOME/data "$LAB_OUT"; sw_vers
cd apps/desktop
for h in guard capture executor overlay; do P=""; [ $h = capture ] && P=-parse-as-library
 ( xcrun swiftc $P -O -target arm64-apple-macosx14.0 local-runtime/skyberga-$h.swift -o $RT/skyberga-$h 2>/tmp/$h.log; echo "$h rc $?" ) & done
xcrun swiftc -O -target arm64-apple-macosx12.0 local-runtime/computer-use-permission.swift -o $RT/cua-permission 2>/dev/null
curl -fsSL -o /tmp/cua.tgz https://github.com/trycua/cua/releases/download/cua-driver-rs-v0.76.7/cua-driver-rs-0.76.7-darwin-universal.tar.gz && mkdir -p /tmp/cua && tar -xf /tmp/cua.tgz -C /tmp/cua && lipo /tmp/cua/*/cua-driver -thin arm64 -output $RT/cua-driver && codesign --force --sign - $RT/cua-driver
npx -y pnpm@10.34.9 install --frozen-lockfile --ignore-scripts > /tmp/pnpm.log 2>&1; echo "pnpm rc $?"; wait
export LAB_DIAG=1
if [ -n "$LAB_DIAG" ]; then python3 "$R/lab/diag.py" local-runtime/skyberga-executor.swift /tmp/executor-diag.swift && xcrun swiftc -O -target arm64-apple-macosx14.0 /tmp/executor-diag.swift -o $RT/skyberga-executor || { echo "diag executor failed"; exit 1; }; fi
cd $R; xcrun swiftc lab/abrir.swift -o $RT/abrir
xcrun swiftc lab/aviso.swift -o $RT/aviso || exit 1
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
D=$(xcrun swift -e 'import AppKit; print(CGMainDisplayID(), Int(NSScreen.main?.backingScaleFactor ?? 1))')
cat > /tmp/prova.env <<P
export PATH="$PATH" HOME="$HOME" LAB_REPO="$R" LAB_OUT="$LAB_OUT" LAB_ROOT="$RT" LAB_DATA="$HOME/data" LAB_DISPLAY="${D% *}" LAB_SCALE="${D#* }" LAB_DIAG="$LAB_DIAG"
P
cp lab/tudo.sh /tmp/tudo.sh; open /Applications/Prova.app
for i in $(seq 1 90); do sleep 5; grep -q '^## fim' "$LAB_OUT/prova.log" 2>/dev/null && break; done
screencapture -x "$LAB_OUT/fim.png"; cat "$LAB_OUT/prova.log"; grep -q '^saida 0' "$LAB_OUT/prova.log"
