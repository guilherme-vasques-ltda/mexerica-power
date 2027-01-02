#!/bin/bash
# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
# Prepares a disposable Mac and runs maos.mjs on it. It changes the language, the keyboard and the
# privacy permissions of the machine: never run it on a person's Mac.
[ "$GITHUB_ACTIONS" = true ] || { echo "only on a disposable runner"; exit 1; }
set -x; R="$PWD"; T="$R/apps/desktop/scripts/mexerica/prova-maos"; OUT="$1"; RT=$HOME/rt; W="$R/apps/desktop"
mkdir -p "$OUT" "$RT" "$HOME/data" /tmp/lab
defaults write -g AppleLanguages '("pt-BR")'; defaults write -g AppleLocale pt_BR
node "$T/rastro.mjs" "$W/local-runtime/skyberga-executor.swift" || exit 1
xcrun swiftc -O "$T/olho.swift" -o /tmp/lab/olho || exit 1
for h in guard capture executor overlay ocr; do P=""; case $h in capture|ocr) P=-parse-as-library;; esac
 xcrun swiftc $P -O -target arm64-apple-macosx14.0 "$W/local-runtime/skyberga-$h.swift" -o "$RT/skyberga-$h" || exit 1; done
xcrun swiftc -O -target arm64-apple-macosx12.0 "$W/local-runtime/computer-use-permission.swift" -o "$RT/cua-permission"
node -e "import('$W/scripts/mexerica/prova-motor/motor.mjs').then((m) => require('fs').writeFileSync('/tmp/lab/motor', m.baixarMotor('/tmp')))" || exit 1
lipo "$(cat /tmp/lab/motor)" -thin arm64 -output "$RT/cua-driver" && codesign --force --sign - "$RT/cua-driver" || exit 1
( cd "$W" && npx -y pnpm@10.34.9 install --frozen-lockfile --ignore-scripts > /tmp/pnpm.log 2>&1 ) || exit 1
node "$W/node_modules/electron/install.js" || exit 1
EL="$(cd "$W" && node -p "require('electron')" | tail -1)"; mkdir -p /tmp/lab/app
echo '{"name":"prova","main":"inicio.cjs","type":"module"}' > /tmp/lab/app/package.json
echo "const cp = require('child_process'), de = cp.spawn; cp.spawn = (f, ...a) => { if (/skyberga-capture/.test(String(f)) && a[1] && Array.isArray(a[1].stdio)) a[1] = { ...a[1], stdio: ['pipe', 'pipe', 'pipe'] }; const c = de(f, ...a); if (/skyberga-(capture|ocr)/.test(String(f))) c.stderr && c.stderr.on('data', (d) => require('fs').appendFileSync('/tmp/lab/rastro', f.split('-').at(-1) + ': ' + d)); return c }; const ut = require('util'), ef = cp.execFile, efs = cp.execFileSync, nota = (f, a, t, e, o) => { const d = Math.round(performance.now() - t); if (e || d > 200) require('fs').appendFileSync('/tmp/lab/rastro', 'olho ' + d + ' ' + String(f).split('-').at(-1) + ' ' + a.join(' ').slice(0, 40) + ' ' + (e ? 'ERRO ' + (e.killed ? 'prazo' : e.code ?? e.status) : 'ok') + '\\\\n') }; const nx = (...a) => ef(...a); nx[ut.promisify.custom] = (f, a, o) => { const t = performance.now(), p = ef[ut.promisify.custom](f, a, o); p.then((r) => nota(f, a, t, null), (e) => nota(f, a, t, e)); return p }; cp.execFile = nx; cp.execFileSync = (f, a, o) => { const t = performance.now(); try { const r = efs(f, a, o); if (/guard/.test(f)) nota(f, a, t, null); return r } catch (e) { if (/guard/.test(f)) nota(f, a, t, e); throw e } }; require('module').syncBuiltinESMExports(); const { app } = require('electron'); app.whenReady().then(() => import('./visto.mjs')).catch((e) => { console.log(String(e && e.stack)); app.exit(1) })" > /tmp/lab/app/inicio.cjs
LAB_SRC="$R" node "$T/junta.mjs" /tmp/lab/app/visto.mjs || exit 1
# macOS gives the permissions to an app, so an app of its own runs the list.
A=/Applications/Prova.app/Contents; sudo mkdir -p $A/MacOS; sudo chown -R "$USER" /Applications/Prova.app
echo 'import Foundation; let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = ["/tmp/tudo.sh"]; try! p.run(); p.waitUntilExit()' > /tmp/app.swift
xcrun swiftc /tmp/app.swift -o $A/MacOS/Prova
echo '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>computer.mexerica.prova</string><key>CFBundleExecutable</key><string>Prova</string><key>CFBundleName</key><string>Prova</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>' > $A/Info.plist
codesign --force -s - /Applications/Prova.app
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do for s in Accessibility ScreenCapture PostEvent ListenEvent SystemPolicyAllFiles; do
 sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier) VALUES ('kTCCService$s','computer.mexerica.prova',0,2,4,1,'UNUSED')"; done; done
sudo xattr -dr com.apple.quarantine "/Applications/Google Chrome.app" "/Applications/Microsoft Edge.app" /Applications/Firefox.app; sudo mkdir -p "/Library/Managed Preferences"; sudo defaults write "/Library/Managed Preferences/com.microsoft.edgemac" HideFirstRunExperience -bool true; mkdir -p "$HOME/Library/Application Support/Microsoft Edge"; touch "$HOME/Library/Application Support/Microsoft Edge/First Run"; ( open -b com.microsoft.edgemac --args --no-first-run --no-default-browser-check; sleep 12; osascript -e "tell application \"System Events\" to get name of every process whose visible is true" ) 
sudo defaults write /Library/Preferences/org.mozilla.firefox EnterprisePoliciesEnabled -bool true; sudo defaults write /Library/Preferences/org.mozilla.firefox SkipTermsOfUse -bool true; sudo defaults write /Library/Preferences/org.mozilla.firefox DontCheckDefaultBrowser -bool true; sudo defaults write /Library/Preferences/org.mozilla.firefox OverrideFirstRunPage ''
sudo killall tccd; killall Finder Dock SystemUIServer cfprefsd; sleep 3
/tmp/lab/olho teclado
D=$(xcrun swift -e 'import AppKit; print(CGMainDisplayID(), Int(NSScreen.main?.backingScaleFactor ?? 1))')
cat > /tmp/tudo.sh <<P
export PATH="$PATH" HOME="$HOME" LANG=pt_BR.UTF-8 LAB_SRC="$R" LAB_ROOT="$RT" LAB_DATA="$HOME/data" LAB_OUT="$OUT" LAB_NOME=agora LAB_RODADAS="${RODADAS:-1}" LAB_DISPLAY="${D% *}" LAB_SCALE="${D#* }"
exec > "$OUT/prova.log" 2>&1; cd "$T"; "$EL" /tmp/lab/app; echo "saida \$?"; echo "## fim"
P
( set +x; while sleep 0.2; do for f in "$OUT"/pede-*; do [ -e "$f" ] || continue; n="${f##*/pede-}"; rm -f "$f"; screencapture -x -t jpg "$OUT/$n.jpg"; done; done ) &
FOTOS=$!
open /Applications/Prova.app
set +x; Q=0; L=0; for i in $(seq 1 330); do sleep 5; grep -q '^## fim' "$OUT/prova.log" 2>/dev/null && break
 N=$(wc -c < "$OUT/prova.log" 2>/dev/null || echo 0); if [ "$N" = "$L" ]; then Q=$((Q+1)); else Q=0; L=$N; fi; [ $Q -gt 30 ] && { echo parado; screencapture -x "$OUT/parado.png"; break; }; done
kill $FOTOS; cp /tmp/lab/perdas "$OUT/perdas.txt" 2>/dev/null; cat "$OUT/prova.log"; grep -q '^saida 0' "$OUT/prova.log"
