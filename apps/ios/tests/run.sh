#!/bin/bash
# Prova de abertura do iPhone antes do envio: Release, pilha de 1 MB, limpa e por cima da versao no TestFlight. Nao vai a main.
set -uo pipefail
cd "$(dirname "$0")/../../.."; root=$PWD; T=$root/apps/ios/tests; W=$RUNNER_TEMP/e; mkdir -p "$W"
export DEVELOPER_DIR=/Applications/Xcode_27.2.app/Contents/Developer
source "$T/ensaio.env"
v=$(sed -n 's/.*aiConsentVersion = "\(.*\)".*/\1/p' apps/ios/nuphos-ios/Services/AccountAPI.swift | head -1); echo "ENSAIO aceite $v"
escolhe() { TIPO="$1" SDK=$(xcrun --sdk iphonesimulator --show-sdk-version) node -e '
const { execSync } = require("child_process"), j = (k) => JSON.parse(execSync("xcrun simctl list -j " + k, { maxBuffer: 1e8 }))
const order = (a, b) => a.localeCompare(b, undefined, { numeric: true }), minor = (v) => v.split(".").slice(0, 2).join(".")
const re = new RegExp(process.env.TIPO)
const rs = j("runtimes").runtimes.filter((r) => r.isAvailable && r.identifier.includes("SimRuntime.iOS") && order(minor(r.version), process.env.SDK) <= 0 && (!process.env.MAIOR || r.version.split(".")[0] === process.env.MAIOR))
  .filter((r) => r.supportedDeviceTypes.some((d) => re.test(d.name))).sort((a, b) => order(a.version, b.version))
const r = rs.at(-1), d = r.supportedDeviceTypes.filter((d) => re.test(d.name)).at(-1)
console.log(d.identifier, r.identifier)'; }
liga() { local d; d=$(escolhe "$1"); U=$(xcrun simctl create ensaio $d) && xcrun simctl boot "$U" && xcrun simctl bootstatus "$U" -b >/dev/null || { echo "ENSAIO sem simulador: $d"; exit 1; }
  xcrun simctl launch "$U" com.apple.Preferences >/dev/null; sleep 8
  xcrun simctl spawn "$U" launchctl list | grep com.apple.Preferences | awk '$1 ~ /^[0-9]+$/{f=1} END{exit !f}' || { echo "ENSAIO a checagem de app aberto nao funciona"; exit 1; }
  xcrun simctl io "$U" screenshot "$W/t.png" >/dev/null 2>&1 && [ -s "$W/t.png" ] || { echo "ENSAIO sem foto da tela"; exit 1; }
  xcrun simctl terminate "$U" com.apple.Preferences; echo "ENSAIO simulador $d ok"; }
if [ -n "${MAIOR:-}" ]; then export MAIOR; xcrun simctl list runtimes | sed 's/^/ENSAIO sistemas /'
  tem() { xcrun simctl list runtimes | grep -q "iOS $MAIOR\."; }
  tem || { ls -d /Applications/Xcode*.app | sed 's/^/ENSAIO xcode /'; for b in $BAIXA; do for v in "-architectureVariant universal" ""; do
    xcodebuild -downloadPlatform iOS -buildVersion "$b" $v > "$W/baixa.log" 2>&1; echo "ENSAIO baixou iOS $b $v: $? $(tail -1 "$W/baixa.log" | tr '\r' ' ' | tail -c 160)"; tem && break 2; done; done; }
  tem || { echo "ENSAIO sem iOS $MAIOR"; exit 1; }; fi
liga "${APARELHO:-^iPhone 17 Pro\$}"
monta() { local n=$1 sha st k a; xcrun simctl shutdown "$U" 2>/dev/null; sha=$(eval echo \$SHA_$n)
  git fetch -q --depth 1 origin "$sha" && git worktree add -q --detach "$W/$n" "$sha" && python3 "$T/ensaio-prepara.py" "$W/$n" || { echo "ENSAIO $n preparo falhou"; exit 1; }
  ( cd "$W/$n/apps/ios" && xcodebuild build -project nuphos-ios.xcodeproj -scheme nuphos-ios -configuration Release -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$W/dd-$n" -clonedSourcePackagesDirPath "$W/spm" ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER= > "$W/$n.log" 2>&1 )
  st=$?; echo "ENSAIO $n montagem=$st $(date +%T)"; [ $st = 0 ] || { grep -E 'error: ' "$W/$n.log" | sort -u | head; exit 1; }
  for k in 1024 8192; do a="$W/$n-$k.app"; cp -R "$W/dd-$n/Build/Products/Release-iphonesimulator/nuphos-ios.app" "$a"
    /usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity dict' -c 'Add :NSAppTransportSecurity:NSAllowsArbitraryLoads bool true' "$a/Info.plist" 2>/dev/null
    python3 "$T/ensaio-pilha.py" "$a/nuphos-ios" $k && codesign -f -s - --preserve-metadata=identifier,entitlements "$a" 2>/dev/null; done
  rm -rf "$W/dd-$n/Build/Intermediates.noindex"
  xcrun simctl boot "$U"; xcrun simctl bootstatus "$U" -b >/dev/null; sleep 15
}
python3 "$T/ensaio-servidor.py" "$root/apps/ios/tests/fixtures/berga-responses.json" "$W/pedidos.log" "$v" & sv=$!; trap 'kill $sv' EXIT
B=computer.mexerica.appios
instala() { xcrun simctl install "$U" "$W/$1.app" || echo "ENSAIO $1 NAO INSTALOU"; }
limpa() { xcrun simctl terminate "$U" $B 2>/dev/null; xcrun simctl uninstall "$U" $B; xcrun simctl keychain "$U" reset; }
# abre <rotulo> [token]
abre() { local r=$1; xcrun simctl terminate "$U" $B 2>/dev/null; sleep 1; rm -f "$W/uso"; : > "$W/pedidos.log"; touch "$W/marca"
  [ -n "${2:-}" ] && export SIMCTL_CHILD_ENSAIO_TOKEN=$2 || unset SIMCTL_CHILD_ENSAIO_TOKEN
  SIMCTL_CHILD_ENSAIO_OUT="$W/uso" xcrun simctl launch "$U" $B -apiBaseURL http://127.0.0.1:8899 > "$W/lanca" 2>&1 || echo "ENSAIO $r nao lancou: $(head -c 300 "$W/lanca" | tr "\n" " ")"; sleep ${ESPERA:-20}
  xcrun simctl spawn "$U" launchctl list | grep "$B" | awk '$1 ~ /^[0-9]+$/{f=1} END{exit !f}' && vivo=ABERTO || vivo=CAIU
  u=$(sed -n 's/.*usada=\([0-9]*\)K.*/\1/p' "$W/uso" 2>/dev/null)
  if [ -z "${LIVRE:-}" ] && { [ $vivo = CAIU ] || [ -z "$u" ] || [ "$u" -gt 700 ]; }; then ruim=1; echo "ENSAIO REPROVADO $r: $vivo, usada=${u:-sem medida}K, limite 700K"; fi
  echo "ENSAIO $r: $vivo $(cat "$W/uso" 2>/dev/null) pedidos=$(grep -c . "$W/pedidos.log") com-conta=$(grep -c conta=sim "$W/pedidos.log")"
  xcrun simctl io "$U" screenshot "$W/t.png" >/dev/null 2>&1; sips -s format jpeg -s formatOptions 55 -Z 900 "$W/t.png" --out "$W/t.jpg" >/dev/null 2>&1; echo "TELA $r $(base64 < "$W/t.jpg" | tr -d '\n')"
  if [ $vivo = CAIU ]; then sleep 6; f=$(find ~/Library/Logs/DiagnosticReports -name 'nuphos-ios*.ips' -newer "$W/marca" | tail -1); [ -n "$f" ] && python3 - "$f" <<'P'
import json,sys
t=open(sys.argv[1]).read().split('\n',1)[1]; d=json.loads(t); e=d.get('exception',{}); print('ENSAIO queda',e.get('type'),e.get('subtype'),e.get('message'))
th=d['threads'][d.get('faultingThread',0)]['frames']; im=d['usedImages']; print('ENSAIO quadros',len(th))
for i,f in enumerate(th):
    if im[f['imageIndex']].get('name')=='nuphos-ios': print('ENSAIO quadro',i,f.get('symbol'),f.get('sourceFile'),f.get('sourceLine'))
P
  fi; }
source "$T/ensaio-roteiro.sh"
sort -u "$W/pedidos.log" | head -60
[ -z "${ruim:-}" ] && echo "ENSAIO fim: passed" || { echo "ENSAIO fim: FAIL"; exit 1; }
