#!/usr/bin/env bash
# Prova descartável: o app publicado, assinado de verdade, se atualiza num Mac do GitHub.
set -euo pipefail
source ensaio/prova.env
P="$PWD/prova"; mkdir -p "$P/site" "$P/publicada" "$P/registros"
[[ "$DE" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$PARA" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
baixar() { gh release download "desktop-v$1" --repo "$GITHUB_REPOSITORY" --dir "$2" --pattern "Mexerica-$1-$3" --pattern SHA256SUMS.txt --clobber
  (cd "$2" && for f in Mexerica-*; do grep -F " $f" SHA256SUMS.txt | tr -d '\r' | awk -v f="$f" '$2==f || $2=="*"f'; done | shasum -a 256 -c); }
baixar "$DE" "$P/publicada" arm64.zip
[ "$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN" --jq '[.path, .event, .head_repository.full_name, .head_branch] | join(" ")')" = ".github/workflows/mexerica-envio-desktop.yml workflow_dispatch $GITHUB_REPOSITORY main" ]
gh run download "$RUN" --repo "$GITHUB_REPOSITORY" --pattern "desktop-release-$PARA-$RUN*" --dir "$P/baixado"
find "$P/baixado" -type f \( -name "Mexerica-$PARA-*.zip*" -o -name "Mexerica-$PARA-*.dmg" -o -name latest-mac.yml -o -name SHA256SUMS.txt \) -exec mv {} "$P/site/" \;
(cd "$P/site" && for f in Mexerica-* latest-mac.yml; do awk -v f="$f" '$2==f' SHA256SUMS.txt; done | shasum -a 256 -c)
grep -qx "version: $PARA" "$P/site/latest-mac.yml"
APP="$HOME/Applications/Mexerica.app"; DADOS="$HOME/Library/Application Support/Mexerica"; EXE="$APP/Contents/MacOS/Mexerica"
versao() { plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist" 2>/dev/null || true; }
abertos() { pgrep -f "$EXE" || true; }
falhou() { echo "FALHOU: $1"; screencapture -x "$P/registros/falha.png" || true; cp "$HOME/Library/Caches/computer.mexerica.desktop.ShipIt/ShipIt_stderr.log" "$P/registros/" 2>/dev/null || true; tail -40 "$P/registros/app.log" || true; exit 1; }
mkdir -p "$HOME/Applications" "$DADOS"
ditto -x -k "$P/publicada/Mexerica-$DE-arm64.zip" "$HOME/Applications"
[ "$(versao)" = "$DE" ] || falhou "instalou $(versao)"
codesign --verify --deep --strict "$APP" && spctl --assess --type execute -v "$APP"
# Os ZIPs e DMGs que vão subir: assinatura, notarização e o app de dentro, com a conferência do envio.
APPLE_TEAM_ID=$(codesign -dvv "$APP" 2>&1 | sed -n 's/^TeamIdentifier=//p'); export APPLE_TEAM_ID; echo "::add-mask::$APPLE_TEAM_ID"
(cd apps/desktop && node --input-type=module -e "const m = await import('./scripts/mexerica/publicar-downloads.mjs'); m.checkMacSignature(m.desktopPlan(process.argv[1]))" "$P/site")
echo "de $DE" > "$DADOS/marcador-prova.txt"
if [ "$MODO" = por-cima ]; then
  "$EXE" > "$P/registros/antes.log" 2>&1 & ANTIGO=$!
  sleep 25; kill -0 "$ANTIGO" 2>/dev/null || falhou "a $DE não ficou aberta"
  osascript -e 'tell application id "computer.mexerica.desktop" to quit' || true
  for _ in $(seq 20); do [ -z "$(abertos)" ] && break; sleep 2; done; pkill -9 -f "$APP" || true; sleep 5
  ditto -x -k "$P/site/Mexerica-$PARA-arm64.zip" "$P/nova"; mv "$APP" "$P/velha.app"; mv "$P/nova/Mexerica.app" "$APP"
  [ "$(versao)" = "$PARA" ] || falhou "por cima ficou $(versao)"
  codesign --verify --deep --strict "$APP" && spctl --assess --type execute -v "$APP"
  open "$APP"; sleep 30; [ -n "$(abertos)" ] || falhou "a $PARA fechou sozinha"
  screencapture -x "$P/registros/aberto.png" || true
  [ "$(cat "$DADOS/marcador-prova.txt")" = "de $DE" ] || falhou "perfil perdido"
  echo "PASSOU: $PARA por cima da $DE, abriu, assinatura da Apple válida, perfil mantido"; exit 0
fi
cp ensaio/current.json ensaio/recovery.json "$P/site/"
printf '[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=download.mexerica.app\n[e]\nsubjectAltName=DNS:download.mexerica.app\nbasicConstraints=critical,CA:true\nextendedKeyUsage=serverAuth\n' > "$P/c.cnf"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$P/key.pem" -out "$P/cert.pem" -config "$P/c.cnf" 2>/dev/null
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "$P/cert.pem"
node ensaio/servidor.mjs "$P/site" 8443 "$P/key.pem" "$P/cert.pem" "$P/registros/servidor.log" & SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null || true' EXIT
sleep 2
INICIO=$SECONDS
if [ "$DE" = "$PARA" ]; then
  "$EXE" --host-resolver-rules="MAP download.mexerica.app 127.0.0.1:8443" > "$P/registros/app.log" 2>&1 &
  sleep 90; for n in releases recovery; do grep -q "200 GET /desktop/$n/current.json" "$P/registros/servidor.log" || falhou "não leu $n"; done
  [ -n "$(abertos)" ] || falhou "fechou sozinho"; echo "PASSOU: a $DE leu os dois anúncios reais"; exit 0
fi
NUPHOS_AUTO_UPDATE_IDLE_SECONDS=30 ELECTRON_ENABLE_LOGGING=1 "$EXE" --host-resolver-rules="MAP download.mexerica.app 127.0.0.1:8443" > "$P/registros/app.log" 2>&1 & ANTIGO=$!
until [ "$(versao)" = "$PARA" ]; do [ $((SECONDS - INICIO)) -lt 600 ] || falhou "ainda na $(versao)"; sleep 3; done
echo "atualizou para $(versao) em $((SECONDS - INICIO)) s"
until [ -n "$(abertos)" ] && ! kill -0 "$ANTIGO" 2>/dev/null; do [ $((SECONDS - INICIO)) -lt 780 ] || falhou "não reabriu"; sleep 3; done
sleep 20; [ -n "$(abertos)" ] || falhou "fechou sozinho"
screencapture -x "$P/registros/reaberto.png" || true
codesign --verify --deep --strict "$APP" && spctl --assess --type execute -v "$APP"
[ "$(cat "$DADOS/marcador-prova.txt")" = "de $DE" ] || falhou "perfil perdido"
for n in releases/current.json recovery/current.json "releases/Mexerica-$PARA-arm64.zip"; do grep -q "200 GET /desktop/$n" "$P/registros/servidor.log" || falhou "não pediu $n"; done
echo "PASSOU: $DE -> $PARA, reabriu sozinho, assinatura da Apple válida, perfil mantido"
