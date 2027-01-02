#!/bin/bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Prepares a disposable Mac and runs maos.mjs on it. It changes the language, the keyboard and the
# privacy permissions of the machine: never run it on a person's Mac.
[ "$GITHUB_ACTIONS" = true ] || { echo "only on a disposable runner"; exit 1; }
set -x; R="$PWD"; T="$R/apps/desktop/scripts/mexerica/prova-maos"; OUT="$1"; RT=$HOME/rt; W="$R/apps/desktop"
mkdir -p "$OUT" "$RT" "$HOME/data" /tmp/lab
defaults write -g AppleLanguages '("pt-BR")'; defaults write -g AppleLocale pt_BR; sudo systemsetup -settimezone America/Sao_Paulo; sudo xattr -dr com.apple.quarantine '/Applications/Microsoft Edge.app'
xcrun swiftc -O "$T/olho.swift" -o /tmp/lab/olho || exit 1
xcrun swiftc -O "$T/sonda.swift" -o /tmp/lab/sonda || exit 1
xcrun swiftc -O "$T/painel.swift" -o /tmp/lab/painel || exit 1
xcrun swiftc -O "$T/mira.swift" -o /tmp/lab/mira || exit 1
xcrun swiftc -O "$T/vigia.swift" -o /tmp/lab/vigia || exit 1
xcrun swiftc -O "$T/menus.swift" -o /tmp/lab/menus || exit 1
xcrun swiftc -O "$T/ponto.swift" -o /tmp/lab/ponto || exit 1
xcrun swiftc -O "$T/datas.swift" -o /tmp/lab/datas || exit 1
touch /tmp/lab/datas.log; DC=/Applications/Datas.app/Contents; sudo mkdir -p $DC/MacOS; sudo chown -R "$USER" /Applications/Datas.app
xcrun swiftc -parse-as-library -O "$T/datas-app.swift" -o $DC/MacOS/Datas 2>/tmp/datas-app.err || { cp "$T/datas-app.swift" /tmp/main.swift; xcrun swiftc -O /tmp/main.swift -o $DC/MacOS/Datas || exit 1; }
echo '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test.datas</string><key>CFBundleExecutable</key><string>Datas</string><key>CFBundleName</key><string>Datas</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>' > $DC/Info.plist
codesign --force -s - /Applications/Datas.app
echo 'import Foundation; DistributedNotificationCenter.default().postNotificationName(.init("conversas.reset"), object: nil, userInfo: nil, deliverImmediately: true)' > /tmp/reset.swift; xcrun swiftc /tmp/reset.swift -o /tmp/lab/reset; touch /tmp/lab/conversas.log; C=/Applications/Conversas.app/Contents; sudo mkdir -p $C/MacOS; sudo chown -R "$USER" /Applications/Conversas.app
xcrun swiftc -O "$T/conversas.swift" -o $C/MacOS/Conversas || exit 1
echo '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test.conversas</string><key>CFBundleExecutable</key><string>Conversas</string><key>CFBundleName</key><string>Conversas</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>' > $C/Info.plist
codesign --force -s - /Applications/Conversas.app
for h in guard capture executor overlay; do P=""; [ $h = capture ] && P=-parse-as-library
 xcrun swiftc $P -O -target arm64-apple-macosx14.0 "$W/local-runtime/skyberga-$h.swift" -o "$RT/skyberga-$h" || exit 1; done
xcrun swiftc -O -target arm64-apple-macosx12.0 "$W/local-runtime/computer-use-permission.swift" -o "$RT/cua-permission"
node -e "import('$W/scripts/mexerica/prova-motor/motor.mjs').then((m) => require('fs').writeFileSync('/tmp/lab/motor', m.baixarMotor('/tmp')))" || exit 1
lipo "$(cat /tmp/lab/motor)" -thin arm64 -output "$RT/cua-driver" && codesign --force --sign - "$RT/cua-driver" || exit 1
( cd "$W" && npx -y pnpm@10.34.9 install --frozen-lockfile --ignore-scripts > /tmp/pnpm.log 2>&1 ) || exit 1
# macOS gives the permissions to an app, so an app of its own runs the list.
A=/Applications/Prova.app/Contents; sudo mkdir -p $A/MacOS; sudo chown -R "$USER" /Applications/Prova.app
echo 'import Foundation; let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = ["/tmp/tudo.sh"]; try! p.run(); p.waitUntilExit()' > /tmp/app.swift
xcrun swiftc /tmp/app.swift -o $A/MacOS/Prova
echo '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>computer.mexerica.prova</string><key>CFBundleExecutable</key><string>Prova</string><key>CFBundleName</key><string>Prova</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>' > $A/Info.plist
codesign --force -s - /Applications/Prova.app
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do for s in Accessibility ScreenCapture PostEvent ListenEvent SystemPolicyAllFiles; do
 sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier) VALUES ('kTCCService$s','computer.mexerica.prova',0,2,4,1,'UNUSED')"; done; done
sudo xattr -dr com.apple.quarantine "/Applications/Google Chrome.app"; sudo killall tccd; killall Finder Dock SystemUIServer cfprefsd; sleep 3
sudo mkdir -p "/Library/Managed Preferences"; echo '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>HideFirstRunExperience</key><true/><key>DefaultBrowserSettingEnabled</key><false/></dict></plist>' | sudo tee "/Library/Managed Preferences/com.microsoft.Edge.plist" >/dev/null; sudo killall cfprefsd
/tmp/lab/olho teclado
D=$(xcrun swift -e 'import AppKit; print(CGMainDisplayID(), Int(NSScreen.main?.backingScaleFactor ?? 1))')
cat > /tmp/tudo.sh <<P
export PATH="$PATH" HOME="$HOME" LANG=pt_BR.UTF-8 LAB_SRC="$R" LAB_ROOT="$RT" LAB_DATA="$HOME/data" LAB_OUT="$OUT" LAB_NOME=agora LAB_RODADAS="${RODADAS:-1}" LAB_DISPLAY="${D% *}" LAB_SCALE="${D#* }"
exec > "$OUT/prova.log" 2>&1; cd "$T"; node --import ./hooks.mjs maos.mjs; echo "saida \$?"; echo "## fim"
P
( set +x; while sleep 0.2; do for f in "$OUT"/pede-*; do [ -e "$f" ] || continue; n="${f##*/pede-}"; rm -f "$f"; screencapture -x -t jpg "$OUT/$n.jpg"; done; done ) &
FOTOS=$!
open /Applications/Prova.app
for i in $(seq 1 330); do sleep 5; grep -q '^## fim' "$OUT/prova.log" 2>/dev/null && break; done
kill $FOTOS; cat "$OUT/prova.log"; grep -q '^saida 0' "$OUT/prova.log"
