#!/bin/bash
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$(uname -s)" = Darwin ]] || exit 1
X="$PWD/apps/desktop/scripts/mexerica/prova-ext"
TMP="$(mktemp -d)"
OUT="$1"
mkdir -p "$OUT"
npm i --no-audit --no-fund --silent --prefix "$TMP" bun@1.4.5
"$TMP/node_modules/.bin/bun" build "$X/mark-entry.ts" --target browser --format iife --outfile "$TMP/mark.js"
xcrun swiftc -O "$X/mark-ax.swift" -o "$TMP/mark-ax"
APP=/Applications/ProvaChrome.app
sudo mkdir -p "$APP/Contents/MacOS"
sudo chown -R "$USER" "$APP"
printf '%s\n' 'import Foundation
let p = Process()
p.executableURL = URL(fileURLWithPath: "/bin/bash")
p.arguments = [CommandLine.arguments[1]]
try p.run()
p.waitUntilExit()
exit(p.terminationStatus)' > "$TMP/entry.swift"
xcrun swiftc "$TMP/entry.swift" -o "$APP/Contents/MacOS/ProvaChrome"
printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>computer.mexerica.provachrome</string><key>CFBundleExecutable</key><string>ProvaChrome</string><key>LSUIElement</key><true/></dict></plist>' > "$APP/Contents/Info.plist"
codesign --force -s - "$APP"
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do
  sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier) VALUES ('kTCCServiceAccessibility','computer.mexerica.provachrome',0,2,4,1,'UNUSED')"
done
sudo xattr -dr com.apple.quarantine '/Applications/Google Chrome.app'
sudo killall tccd
NODE="$(command -v node)"
printf 'export LAB_OUT=%q LAB_MARK=%q\n%q %q > %q 2>&1\nprintf "%%s\\n" "$?" > %q\n' \
  "$OUT" "$TMP" "$NODE" "$X/mark-bench.mjs" "$OUT/mark.log" "$OUT/completed" > "$TMP/run.sh"
open "$APP" --args "$TMP/run.sh"
for attempt in $(seq 1 30); do
  if [[ -s "$OUT/completed" ]]; then
    cat "$OUT/mark.log"
    grep -qx 0 "$OUT/completed"
    exit
  fi
  sleep 2
done
[[ ! -e "$OUT/mark.log" ]] || cat "$OUT/mark.log"
exit 1
