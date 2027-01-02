#!/bin/bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Prepares a disposable Mac and runs maos.mjs on it. It changes the language, the keyboard and the
# privacy permissions of the machine: never run it on a person's Mac.
[ "$GITHUB_ACTIONS" = true ] || { echo "only on a disposable runner"; exit 1; }
set -x; R="$PWD"; T="$R/apps/desktop/scripts/mexerica/prova-maos"; X="$R/apps/desktop/scripts/mexerica/prova-ext"; OUT="$1"; RT=$HOME/rt; W="$R/apps/desktop"
mkdir -p "$OUT" "$RT" "$HOME/data" /tmp/lab
defaults write -g AppleLanguages '("pt-BR")'; defaults write -g AppleLocale pt_BR
for h in guard capture executor overlay; do P=""; [ $h = capture ] && P=-parse-as-library
 xcrun swiftc $P -O -target arm64-apple-macosx14.0 "$W/local-runtime/skyberga-$h.swift" -o "$RT/skyberga-$h" || exit 1; done
xcrun swiftc -O -target arm64-apple-macosx12.0 "$W/local-runtime/computer-use-permission.swift" -o "$RT/cua-permission"
node -e "import('$W/scripts/mexerica/prova-motor/motor.mjs').then((m) => require('fs').writeFileSync('/tmp/lab/motor', m.baixarMotor('/tmp')))" || exit 1
lipo "$(cat /tmp/lab/motor)" -thin arm64 -output "$RT/cua-driver" && codesign --force --sign - "$RT/cua-driver" || exit 1
npm i -g bun@1.4.5 >/tmp/bun.log 2>&1 && ( cd "$R" && bun install --frozen-lockfile > /tmp/buni.log 2>&1 ) && bun build "$X/mark-entry.ts" --target browser --format iife --outfile /tmp/lab/mark.js || exit 1
mkdir -p /tmp/lab/ext/icons
cp "$W/chrome-extension/manifest.json" "$W/chrome-extension/popup.html" /tmp/lab/ext/ &&
 cp "$W/build/icon.png" /tmp/lab/ext/icons/mexerica.png &&
 bun build "$X/bound-worker.ts" --target browser --outfile /tmp/lab/ext/service-worker.js &&
 bun build "$X/bound-content.ts" --target browser --format iife --outfile /tmp/lab/ext/bound-content.js || exit 1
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
D=$(xcrun swift -e 'import AppKit; print(CGMainDisplayID(), Int(NSScreen.main?.backingScaleFactor ?? 1))')
cat > /tmp/tudo.sh <<P
export PATH="$PATH" HOME="$HOME" LANG=pt_BR.UTF-8 LAB_SRC="$R" LAB_ROOT="$RT" LAB_DATA="$HOME/data" LAB_OUT="$OUT" LAB_MARK=/tmp/lab LAB_NATIVE=1 LAB_BOUND=1 LAB_NOME=agora LAB_RODADAS="${RODADAS:-1}" LAB_DISPLAY="${D% *}" LAB_SCALE="${D#* }"
exec > "$OUT/prova.log" 2>&1; cd "$X"; node --import "$T/hooks.mjs" --input-type=module -e 'setTimeout(() => process.exit(124), 150_000).unref(); import("./mark-bench.mjs").then(() => process.exit(0), (error) => { console.error(error); process.exit(1) })'; echo "saida \$?"; echo "## fim"
P
open /Applications/Prova.app
for i in $(seq 1 36); do sleep 5; grep -q '^## fim' "$OUT/prova.log" 2>/dev/null && break; done
cat "$OUT/prova.log"; grep -q '^saida 0' "$OUT/prova.log"
