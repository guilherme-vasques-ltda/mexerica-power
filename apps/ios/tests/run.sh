#!/bin/bash
# Ensaio da revisao do PR 4028: iPad, letra grande e Urdu. Nunca vai a main.
set -uo pipefail
cd "$(dirname "$0")/.."; W=$RUNNER_TEMP/r; mkdir -p "$W"
export DEVELOPER_DIR=/Applications/Xcode_27.2.app/Contents/Developer
xcodebuild build-for-testing -project nuphos-ios.xcodeproj -scheme nuphos-ios -destination 'generic/platform=iOS Simulator' -derivedDataPath "$W/dd" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= > "$W/build.log" 2>&1 || { grep -E 'error: ' "$W/build.log" | sort -u | head -40; exit 1; }
cria() { TIPO="$1" SDK=$(xcrun --sdk iphonesimulator --show-sdk-version) node -e '
const { execSync } = require("child_process"), j = JSON.parse(execSync("xcrun simctl list -j runtimes", { maxBuffer: 1e8 }))
const order = (a, b) => a.localeCompare(b, undefined, { numeric: true }), minor = (v) => v.split(".").slice(0, 2).join("."), re = new RegExp(process.env.TIPO)
const rs = j.runtimes.filter((r) => r.isAvailable && r.identifier.includes("SimRuntime.iOS") && order(minor(r.version), process.env.SDK) <= 0)
  .filter((r) => r.supportedDeviceTypes.some((d) => re.test(d.name))).sort((a, b) => order(a.version, b.version))
const r = rs.at(-1), d = r.supportedDeviceTypes.filter((d) => re.test(d.name)).at(-1); console.log(d.identifier, r.identifier)'; }
# roda <nome> <udid> <tema> <idioma> <letra ou -> <deitado> <testes...>
roda() { local n=$1 u=$2 t=$3 i=$4 l=$5 d=$6; shift 6; local only=(); for x in "$@"; do only+=("-only-testing:nuphos-iosUITests/RevisaoUITests/$x"); done
  xcrun simctl ui "$u" appearance "$([ "$t" = escuro ] && echo dark || echo light)"; mkdir -p "$W/$n"
  [ "$l" = - ] || export TEST_RUNNER_REV_LETRA=$l
  TEST_RUNNER_NUPHOS_SHOTS="$W/$n" TEST_RUNNER_REV_NOME="$n" TEST_RUNNER_REV_TEMA="$t" TEST_RUNNER_REV_IDIOMA="$i" TEST_RUNNER_REV_DEITADO="$d" \
    xcodebuild test-without-building -project nuphos-ios.xcodeproj -scheme nuphos-ios -destination "id=$u" -derivedDataPath "$W/dd" \
    -testLanguage en -testRegion US -parallel-testing-enabled NO "${only[@]}" > "$W/$n.log" 2>&1
  unset TEST_RUNNER_REV_LETRA; echo "=== $n"; grep -E "^Test Case .*(passed|failed)|^REV\||[^a-z]error: " "$W/$n.log"
  for f in "$W/$n"/*.png; do [ -f "$f" ] || continue; sips -s format jpeg -s formatOptions 60 -Z 1300 "$f" --out "$W/t.jpg" >/dev/null 2>&1; echo "TELA $(basename "$f" .png) $(base64 < "$W/t.jpg" | tr -d '\n')"; done; }
FONE="testFotoBerga testFotoConversas testFotoTrabalhos testFotoCaixa testFotoAreasPesquisar testFotoProjetos testFotoProjeto testFotoLogin"
PAD="testFotoConversas testFotoTrabalhos testFotoCaixa testFotoProjetos testFotoProjeto testFotoProjetoCheioEVazio"
U=$(xcrun simctl create fone $(cria '^iPhone 17 Pro$')); xcrun simctl boot "$U"; xcrun simctl bootstatus "$U" -b >/dev/null
roda fone-urdu "$U" claro ur - 0 $FONE
roda fone-letra "$U" claro pt-BR UICTContentSizeCategoryAccessibilityL 0 $FONE
xcrun simctl shutdown "$U"
P=$(xcrun simctl create ipad $(cria '^iPad mini')); xcrun simctl boot "$P"; xcrun simctl bootstatus "$P" -b >/dev/null
roda ipad-claro "$P" claro pt-BR - 1 $PAD testFotoSemRede testFotoLogin
roda ipad-escuro "$P" escuro pt-BR - 0 $PAD
roda ipad-urdu "$P" claro ur - 1 testFotoConversas testFotoProjeto
echo "ENSAIO fim: passed"
