#!/usr/bin/env bash
# Capturas da App Store no Simulador, em resolução nativa: iPhone 6,9" (1320x2868) e iPad 13" (2064x2752).
# Dados fictícios ("Loja da Ana") da fixture tests/fixtures/mexerica-home-responses.json; nada sai do Mac.
#
#   bash apps/ios/mexerica/loja/capturas.sh [pasta de saída]
#
# Põe cada Simulador em português do Brasil (data e teclado), fixa a barra do sistema em 9:41 e roda
# MexericaLojaCapturasUITests. As imagens saem em <pasta>/iphone e <pasta>/ipad; uma tela que não
# abriu deixa um .txt ao lado, com o que havia nela.
set -uo pipefail
cd "$(dirname "$0")/../.."
out=${1:-$PWD/capturas-loja}
derived=${DERIVED_DATA:-$(mktemp -d)}
mkdir -p "$out"
xcodebuild build-for-testing -project nuphos-ios.xcodeproj -scheme nuphos-ios -sdk iphonesimulator \
  -destination "generic/platform=iOS Simulator" -derivedDataPath "$derived" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= > "$out/build.log" 2>&1
status=$?
echo "build exit=$status"
[ "$status" = 0 ] || { grep -E "error:" "$out/build.log" | sort -u | head -20; tail -5 "$out/build.log"; exit 1; }
capture() { # nome do aparelho, pasta
  local id
  id=$(xcrun simctl list devices available | grep -F "$1 (" | head -1 | grep -oE "[0-9A-F-]{36}")
  [ -n "$id" ] || { echo "sem aparelho: $1"; return 1; }
  xcrun simctl boot "$id" 2>/dev/null; xcrun simctl bootstatus "$id" -b > /dev/null 2>&1
  xcrun simctl spawn "$id" defaults write "Apple Global Domain" AppleLanguages -array pt-BR
  xcrun simctl spawn "$id" defaults write "Apple Global Domain" AppleLocale -string pt_BR
  xcrun simctl spawn "$id" defaults write "Apple Global Domain" AppleKeyboards -array pt_BR@sw=QWERTY "emoji@sw=Emoji"
  xcrun simctl shutdown "$id"; xcrun simctl boot "$id"; xcrun simctl bootstatus "$id" -b > /dev/null 2>&1
  xcrun simctl status_bar "$id" override --time "9:41" --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4
  mkdir -p "$out/$2"
  TEST_RUNNER_NUPHOS_SHOTS="$out/$2" xcodebuild test-without-building -project nuphos-ios.xcodeproj -scheme nuphos-ios \
    -destination "id=$id" -derivedDataPath "$derived" -parallel-testing-enabled NO \
    -only-testing:nuphos-iosUITests/MexericaLojaCapturasUITests > "$out/$2.log" 2>&1
  echo "$1: xcodebuild exit=$?"
  grep -E "Test Case .*(passed|failed)|error:" "$out/$2.log" | cut -c1-220
  xcrun simctl status_bar "$id" clear; xcrun simctl shutdown "$id"
}
capture "iPhone 17 Pro Max" iphone
capture "iPad Pro 13-inch" ipad
for f in "$out"/*/*.png; do echo "$(basename "$(dirname "$f")")/$(basename "$f") $(sips -g pixelWidth -g pixelHeight "$f" | awk '/pixel/{printf "%s ", $2}')"; done
