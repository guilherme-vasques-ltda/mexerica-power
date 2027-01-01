#!/bin/bash
# Proof branch only: takes the App Store screenshots on one device and leaves them in the log, the one file this job keeps.
set -uo pipefail
cd "$(dirname "$0")/.."
falhou=0
out=$(mktemp -d); derived=$(mktemp -d)
say() { echo "$(date +%T) $*"; }
# Nothing here may hold the job past its limit, which would lose the log.
limit() { local s=$1; shift; perl -e 'alarm shift; exec @ARGV or die' "$s" "$@"; }
finish() {
  tar -C "$out" --exclude build.log -czf "$out.tgz" .
  echo "INICIO-CAPTURAS"; base64 -b 120 -i "$out.tgz"; echo; echo "FIM-CAPTURAS"
}
trap finish EXIT
say build
limit 2400 xcodebuild build-for-testing -project nuphos-ios.xcodeproj -scheme nuphos-ios -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$derived" ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= > "$out/build.log" 2>&1
status=$?
say "build $status"
[ "$status" = 0 ] || { grep -E 'error:' "$out/build.log" | sort -u | head; exit 1; }
capturar() {
device=$1; pasta=$2-$3; lingua=$3; idioma=pt-BR; regiao=pt_BR
[ "$lingua" = en ] && { idioma=en; regiao=en_US; }
type=$(xcrun simctl list devicetypes | grep -F "$device" | head -1 | sed -E 's/.*\((com[^)]*)\).*/\1/')
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
runtime=$(xcrun simctl list runtimes | grep -F "iOS $sdk" | grep -oE 'com.apple.CoreSimulator.SimRuntime.iOS-[0-9-]+$' | tail -1)
[ -n "$runtime" ] || runtime=$(xcrun simctl list runtimes | grep -oE 'com.apple.CoreSimulator.SimRuntime.iOS[^ ]*' | tail -1)
say "$device, $type, $runtime"
id=$(xcrun simctl create loja "$type" "$runtime")
# The system's own language, for the date on the iPad's bar; written before the first start.
prefs="$HOME/Library/Developer/CoreSimulator/Devices/$id/data/Library/Preferences"
mkdir -p "$prefs"
plutil -create xml1 "$prefs/.GlobalPreferences.plist"
plutil -insert AppleLanguages -json "[\"$idioma\"]" "$prefs/.GlobalPreferences.plist"
plutil -insert AppleLocale -string "$regiao" "$prefs/.GlobalPreferences.plist"
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
limit 60 xcrun simctl boot "$id"; limit 600 xcrun simctl bootstatus "$id" -b > /dev/null; say "boot $?"
limit 60 xcrun simctl ui "$id" appearance light
for try in 1 2 3 4; do
  limit 150 xcrun simctl status_bar "$id" override --time "9:41" --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4; say "barra $?"
  limit 60 xcrun simctl status_bar "$id" list | tee /dev/stderr | grep -q "9:41" && break
  sleep 15
done
mkdir -p "$out/$pasta"
( while :; do
  for pede in "$out/$pasta"/*.pede; do
    [ -e "$pede" ] || continue
    limit 30 xcrun simctl io "$id" screenshot "${pede%.pede}.png" > /dev/null 2>&1 && rm -f "$pede"
  done
  sleep 0.5
done ) & fotos=$!
TEST_RUNNER_NUPHOS_SHOTS_LANG="$lingua" TEST_RUNNER_NUPHOS_SHOTS="$out/$pasta" limit 1500 xcodebuild test-without-building -project nuphos-ios.xcodeproj -scheme nuphos-ios \
  -destination "id=$id" -derivedDataPath "$derived" -parallel-testing-enabled NO \
  -retry-tests-on-failure -test-iterations 2 -only-testing:nuphos-iosUITests/MexericaLojaCapturasUITests -skip-testing:nuphos-iosUITests/MexericaLojaCapturasUITests/test01Berga > "$out/$pasta-testes.log" 2>&1
status=$?
kill "$fotos" 2>/dev/null
say "testes $status"
grep -E "Test Case .*(passed|failed)|error:" "$out/$pasta-testes.log" | cut -c1-240
[ "$status" = 0 ] || falhou=1
limit 60 xcrun simctl shutdown "$id"
}
capturar "iPhone 17 Pro (" iphone pt
capturar "iPhone 17 Pro (" iphone en
capturar "iPad Pro 13-inch (M5)" ipad pt
capturar "iPad Pro 13-inch (M5)" ipad en
exit "$falhou"
