#!/bin/bash
set -x; R="$PWD"; export LAB_OUT="$1"; RT=$HOME/rt; mkdir -p $RT $HOME/data "$LAB_OUT"; sw_vers
HOMEBREW_NO_AUTO_UPDATE=1 brew install --cask blackhole-2ch; HOMEBREW_NO_AUTO_UPDATE=1 brew install switchaudio-osx
git clone -q --depth 1 https://github.com/ExistentialAudio/BlackHole.git /tmp/bh && (cd /tmp/bh && xcodebuild -project BlackHole.xcodeproj -configuration Release CONFIGURATION_BUILD_DIR=/tmp/bh/out PRODUCT_BUNDLE_IDENTIFIER=lab.falante CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO 'GCC_PREPROCESSOR_DEFINITIONS=$GCC_PREPROCESSOR_DEFINITIONS kNumber_Of_Channels=2 kPlugIn_BundleID=\"lab.falante\" kDriver_Name=\"Falante\"' 2>&1 | tail -5; ls out; sudo cp -R out/BlackHole.driver /Library/Audio/Plug-Ins/HAL/Falante.driver; sudo codesign --force --deep -s - /Library/Audio/Plug-Ins/HAL/Falante.driver; sudo chown -R root:wheel /Library/Audio/Plug-Ins/HAL/Falante.driver)
sudo killall coreaudiod; sleep 4; SwitchAudioSource -a; SwitchAudioSource -t input -s "BlackHole 2ch"; SwitchAudioSource -t output -s "Falante 2ch"; SwitchAudioSource -a | grep -q Falante || exit 1; osascript -e 'set volume output volume 90 input volume 90'
cd apps/desktop
xcrun swiftc -O -target arm64-apple-macosx14.0 local-runtime/skyberga-asr.swift -o $RT/skyberga-asr || exit 1
xcrun swiftc -O $R/lab/sala.swift -o $RT/sala || exit 1
xcrun swiftc -O $R/lab/mic.swift -o $RT/mic || exit 1
xcrun swiftc -O -target arm64-apple-macosx14.0 $R/lab/antes.swift -o $RT/antes || exit 1
xcrun swiftc -Onone -target arm64-apple-macosx14.0 local-runtime/skyberga-voice.swift -o $RT/vteste && $RT/vteste --self-test 2>&1 | grep -iE "ok|fatal|stopped|heard" ; xcrun swiftc -O -target arm64-apple-macosx14.0 local-runtime/skyberga-voice.swift -o $RT/skyberga-voice || exit 1; $RT/skyberga-voice --self-test || exit 1
xcrun swiftc -O -target arm64-apple-macosx14.0 $R/lab/ouvido.swift -o $RT/ouvido || exit 1
xcrun swiftc -O -target arm64-apple-macosx14.0 $R/lab/vpio.swift -o $RT/vpio || exit 1
xcrun swiftc $R/lab/idiomas.swift -o $RT/idiomas
xcrun swiftc -parse-as-library -target arm64-apple-macosx26.0 $R/lab/instalar.swift -o $RT/instalar
cd $R; $RT/skyberga-asr --self-test; bash $R/lab/sons.sh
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
for i in $(seq 1 800); do sleep 5; grep -q '^## fim' "$LAB_OUT/prova.log" 2>/dev/null && break; done
screencapture -x "$LAB_OUT/fim.png"; cat "$LAB_OUT/prova.log"; grep -q '^## fim' "$LAB_OUT/prova.log"
