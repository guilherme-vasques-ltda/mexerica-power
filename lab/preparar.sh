#!/bin/bash
set -x; R="$PWD"; export LAB_OUT="$1"; RT=$HOME/rt; mkdir -p $RT $HOME/data "$LAB_OUT"; sw_vers
HOMEBREW_NO_AUTO_UPDATE=1 brew install --cask blackhole-2ch; HOMEBREW_NO_AUTO_UPDATE=1 brew install switchaudio-osx
sudo killall coreaudiod; sleep 4; SwitchAudioSource -a; SwitchAudioSource -t input -s "BlackHole 2ch"; SwitchAudioSource -t output -s "BlackHole 2ch"; osascript -e 'set volume output volume 90 input volume 90'
cd apps/desktop
sed 's/panel.sharingType = .none/panel.sharingType = .readOnly/' local-runtime/skyberga-overlay.swift > /tmp/overlay.swift
for h in guard capture ocr asr executor fixture live-audio; do P=""; { [ $h = capture ] || [ $h = ocr ]; } && P=-parse-as-library
 ( xcrun swiftc $P -O -target arm64-apple-macosx14.0 local-runtime/skyberga-$h.swift -o $RT/skyberga-$h 2>/tmp/$h.log; echo "$h rc $?" ) & done
xcrun swiftc -O -target arm64-apple-macosx14.0 /tmp/overlay.swift -o $RT/skyberga-overlay 2>/tmp/ov.log; echo "overlay rc $?"
xcrun swiftc -O -target arm64-apple-macosx12.0 local-runtime/computer-use-permission.swift -o $RT/cua-permission 2>/dev/null
xcrun swiftc $R/lab/idiomas.swift -o $RT/idiomas
xcrun swiftc -parse-as-library -target arm64-apple-macosx26.0 $R/lab/instalar.swift -o $RT/instalar
curl -fsSL -o /tmp/cua.tgz https://github.com/trycua/cua/releases/download/cua-driver-rs-v0.76.7/cua-driver-rs-0.76.7-darwin-universal.tar.gz && mkdir -p /tmp/cua && tar -xf /tmp/cua.tgz -C /tmp/cua && lipo /tmp/cua/*/cua-driver -thin arm64 -output $RT/cua-driver && codesign --force --sign - $RT/cua-driver
npx -y pnpm@10.34.9 install --frozen-lockfile --ignore-scripts > /tmp/pnpm.log 2>&1; echo "pnpm rc $?"; wait
cd $R; $RT/skyberga-asr --self-test
A=/Applications/Prova.app/Contents; sudo mkdir -p $A/MacOS; sudo chown -R $USER /Applications/Prova.app; xcrun swiftc lab/app.swift -o $A/MacOS/Prova
cat > $A/Info.plist <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>computer.mexerica.prova</string><key>CFBundleExecutable</key><string>Prova</string><key>CFBundleName</key><string>Prova</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/><key>NSMicrophoneUsageDescription</key><string>prova</string><key>NSSpeechRecognitionUsageDescription</key><string>prova</string></dict></plist>
P
codesign --force -s - /Applications/Prova.app
for db in "/Library/Application Support/com.apple.TCC/TCC.db" "$HOME/Library/Application Support/com.apple.TCC/TCC.db"; do for s in Accessibility ScreenCapture PostEvent ListenEvent Microphone SpeechRecognition; do
 sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service,client,client_type,auth_value,auth_reason,auth_version,indirect_object_identifier) VALUES ('kTCCService$s','computer.mexerica.prova',0,2,4,1,'UNUSED')"; done; done
sudo killall tccd; defaults write com.apple.assistant.support "Dictation Enabled" -bool true; defaults write com.apple.HIToolbox AppleDictationAutoEnable -int 1
D=$(xcrun swift -e 'import AppKit; print(CGMainDisplayID(), Int(NSScreen.main?.backingScaleFactor ?? 1))')
cat > /tmp/prova.env <<P
export PATH="$PATH" HOME="$HOME" LAB_REPO="$R" LAB_OUT="$LAB_OUT" LAB_ROOT="$RT" LAB_DATA="$HOME/data" LAB_DISPLAY="${D% *}" LAB_SCALE="${D#* }"
P
cp lab/tudo.sh /tmp/tudo.sh; open /Applications/Prova.app
for i in $(seq 1 90); do sleep 5; grep -q '^## fim' "$LAB_OUT/prova.log" 2>/dev/null && break; done
screencapture -x "$LAB_OUT/fim.png"; cat "$LAB_OUT/prova.log"; grep -q '^## fim' "$LAB_OUT/prova.log"
