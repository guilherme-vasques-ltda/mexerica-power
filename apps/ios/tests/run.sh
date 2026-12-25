#!/bin/bash
# Proof branch only: takes the App Store screenshots on one device and leaves them in the log, the one file this job keeps.
set -uo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d); derived=$(mktemp -d)
say() { echo "$(date +%T) $*"; }
# Nothing here may hold the job past its limit, which would lose the log.
limit() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV or die' "$s" "$@"; }
finish() {
  tar -C "$out" --exclude build.log -czf "$out.tgz" .
  echo "INICIO-CAPTURAS"; base64 -b 120 -i "$out.tgz"; echo; echo "FIM-CAPTURAS"
}
trap finish EXIT
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
runtime=$(xcrun simctl list runtimes | grep -F "iOS $sdk" | grep -oE 'com.apple.CoreSimulator.SimRuntime.iOS-[0-9-]+$' | tail -1)
[ -n "$runtime" ] || runtime=$(xcrun simctl list runtimes | grep -oE 'com.apple.CoreSimulator.SimRuntime.iOS[^ ]*' | tail -1)
# The narrowest iPhone this iOS still runs, by width in points.
for device in "iPhone SE (1st generation)" "iPhone SE (3rd generation)" "iPhone SE (2nd generation)" "iPhone 13 mini" "iPhone 12 mini" "iPhone 11 Pro" "iPhone 17e" "iPhone 16e"; do
  type=$(xcrun simctl list devicetypes | grep -F "$device (com." | head -1 | sed -E 's/.*\((com[^)]*)\).*/\1/')
  [ -n "$type" ] && id=$(xcrun simctl create loja "$type" "$runtime" 2>/dev/null) && break
  say "$device: nao roda aqui"; id=
done
[ -n "$id" ] || { say "nenhum aparelho"; exit 1; }
say "$device, $type, $runtime"
say build
limit 2400 xcodebuild build-for-testing -project nuphos-ios.xcodeproj -scheme nuphos-ios -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$derived" ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= > "$out/build.log" 2>&1
status=$?
say "build $status"
[ "$status" = 0 ] || { grep -E 'error:' "$out/build.log" | sort -u | head; exit 1; }
# The system's own language, for the date on the iPad's bar; written before the first start.
prefs="$HOME/Library/Developer/CoreSimulator/Devices/$id/data/Library/Preferences"
mkdir -p "$prefs"
plutil -create xml1 "$prefs/.GlobalPreferences.plist"
plutil -insert AppleLanguages -json '["pt-BR"]' "$prefs/.GlobalPreferences.plist"
plutil -insert AppleLocale -string pt_BR "$prefs/.GlobalPreferences.plist"
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
limit 60 xcrun simctl boot "$id"; limit 600 xcrun simctl bootstatus "$id" -b > /dev/null; say "boot $?"
limit 60 xcrun simctl ui "$id" appearance light
for try in 1 2 3 4; do
  limit 150 xcrun simctl status_bar "$id" override --time "9:41" --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4; say "barra $?"
  limit 60 xcrun simctl status_bar "$id" list | tee /dev/stderr | grep -q "9:41" && break
  sleep 15
done
TEST_RUNNER_NUPHOS_SHOTS="$out" limit 1500 xcodebuild test-without-building -project nuphos-ios.xcodeproj -scheme nuphos-ios \
  -destination "id=$id" -derivedDataPath "$derived" -parallel-testing-enabled NO \
  -only-testing:nuphos-iosUITests/ProvaFaixaVozUITests > "$out/testes.log" 2>&1
status=$?
say "testes $status"
grep -E "Test Case .*(passed|failed)|PROVA-FAIXA|error:" "$out/testes.log" | cut -c1-240
exit "$status"
