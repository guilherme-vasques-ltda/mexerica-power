#!/bin/bash
set -x; R="$PWD"; export LAB_OUT="$1"; RT=$HOME/rt; mkdir -p $RT "$LAB_OUT"; sw_vers
xcrun swiftc lab/idiomas.swift -o $RT/idiomas
xcrun swiftc -parse-as-library -target arm64-apple-macosx26.0 lab/instalar.swift -o $RT/instalar
xcrun swiftc -D PESO -O -target arm64-apple-macosx14.0 lab/sonda.swift -o $RT/sonda || xcrun swiftc -O -target arm64-apple-macosx14.0 lab/sonda.swift -o $RT/sonda || exit 1
A=/Applications/Prova.app/Contents; sudo mkdir -p $A/MacOS; sudo chown -R $USER /Applications/Prova.app; xcrun swiftc lab/app.swift -o $A/MacOS/Prova
cat > $A/Info.plist <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>computer.mexerica.prova</string><key>CFBundleExecutable</key><string>Prova</string><key>CFBundleName</key><string>Prova</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/><key>NSMicrophoneUsageDescription</key><string>prova</string><key>NSSpeechRecognitionUsageDescription</key><string>prova</string></dict></plist>
P
codesign --force -s - /Applications/Prova.app
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do for s in Microphone SpeechRecognition; do
 sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier) VALUES ('kTCCService$s','computer.mexerica.prova',0,2,4,1,'UNUSED')"; done; done
sudo killall tccd; defaults write com.apple.assistant.support "Dictation Enabled" -bool true; defaults write com.apple.HIToolbox AppleDictationAutoEnable -int 1
cat > /tmp/prova.env <<P
export PATH="$PATH" HOME="$HOME" LAB_REPO="$R" LAB_OUT="$LAB_OUT" LAB_ROOT="$RT"
P
cp lab/tudo.sh /tmp/tudo.sh; open /Applications/Prova.app
for i in $(seq 1 330); do sleep 5; grep -q '^## fim' "$LAB_OUT/prova.log" 2>/dev/null && break; done
tail -c 3000 "$LAB_OUT/prova.log"; rm -rf "$LAB_OUT/fala"; grep -q '^## fim' "$LAB_OUT/prova.log"
