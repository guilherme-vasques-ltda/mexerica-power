#!/usr/bin/env bash
# Prova descartável: o app publicado, assinado de verdade, se atualiza num Mac do GitHub.
set -euo pipefail
source ensaio/prova-mac.env
P="$PWD/prova"; mkdir -p "$P/site" "$P/publicada" "$P/registros"
[[ "$DE" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$PARA" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
baixar() { gh release download "desktop-v$1" --repo "$GITHUB_REPOSITORY" --dir "$2" --pattern "Mexerica-$1-arm64.zip" --pattern SHA256SUMS.txt --clobber
  (cd "$2" && grep -F " Mexerica-$1-arm64.zip" SHA256SUMS.txt | grep -v blockmap | tr -d '\r' | shasum -a 256 -c); }
baixar "$DE" "$P/publicada"
if [ -n "$RUN" ]; then
  [ "$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN" --jq '[.path, .event, .head_repository.full_name, .head_branch] | join(" ")')" = ".github/workflows/mexerica-envio-desktop.yml workflow_dispatch $GITHUB_REPOSITORY main" ]
  gh run download "$RUN" --repo "$GITHUB_REPOSITORY" --pattern "desktop-release-$PARA-$RUN*" --dir "$P/baixado"
  find "$P/baixado" -type f \( -name "Mexerica-$PARA-arm64.zip*" -o -name latest-mac.yml \) -exec cp {} "$P/site/" \;
else
  baixar "$PARA" "$P/site"; cp ensaio/latest-mac.yml "$P/site/"
fi
grep -qx "version: $PARA" "$P/site/latest-mac.yml"
printf '%s\n' "$ASSINATURA" > "$P/site/latest-mac.yml.sig"
shasum -a 256 "$P"/site/*
APP="$HOME/Applications/Mexerica.app"; DADOS="$HOME/Library/Application Support/Mexerica"; EXE="$APP/Contents/MacOS/Mexerica"
versao() { plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist" 2>/dev/null || true; }
abertos() { pgrep -f "$EXE" || true; }
falhou() { echo "FALHOU: $1"; screencapture -x "$P/registros/falha.png" || true; cp "$HOME/Library/Caches/computer.mexerica.desktop.ShipIt/ShipIt_stderr.log" "$P/registros/" 2>/dev/null || true; tail -40 "$P/registros/app.log" || true; exit 1; }
mkdir -p "$HOME/Applications" "$DADOS"
ditto -x -k "$P/publicada/Mexerica-$DE-arm64.zip" "$HOME/Applications"
[ "$(versao)" = "$DE" ] || falhou "instalou $(versao)"
codesign --verify --deep --strict "$APP" && spctl --assess --type execute -v "$APP"
echo "de $DE" > "$DADOS/marcador-prova.txt"
printf '[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=download.mexerica.app\n[e]\nsubjectAltName=DNS:download.mexerica.app\nbasicConstraints=critical,CA:true\nextendedKeyUsage=serverAuth\n' > "$P/c.cnf"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$P/key.pem" -out "$P/cert.pem" -config "$P/c.cnf" 2>/dev/null
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "$P/cert.pem"
node apps/desktop/scripts/mexerica/feed-local.mjs "$P/site" 8443 "$P/key.pem" "$P/cert.pem" "$P/registros/servidor.log" & SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null || true' EXIT
sleep 2
INICIO=$SECONDS
NUPHOS_AUTO_UPDATE_IDLE_SECONDS=30 ELECTRON_ENABLE_LOGGING=1 "$EXE" --host-resolver-rules="MAP download.mexerica.app 127.0.0.1:8443" > "$P/registros/app.log" 2>&1 & ANTIGO=$!
until [ "$(versao)" = "$PARA" ]; do [ $((SECONDS - INICIO)) -lt 600 ] || falhou "ainda na $(versao)"; sleep 3; done
echo "atualizou para $(versao) em $((SECONDS - INICIO)) s"
until [ -n "$(abertos)" ] && ! kill -0 "$ANTIGO" 2>/dev/null; do [ $((SECONDS - INICIO)) -lt 780 ] || falhou "não reabriu"; sleep 3; done
sleep 20; [ -n "$(abertos)" ] || falhou "fechou sozinho"
screencapture -x "$P/registros/reaberto.png" || true
codesign --verify --deep --strict "$APP" && spctl --assess --type execute -v "$APP"
[ "$(cat "$DADOS/marcador-prova.txt")" = "de $DE" ] || falhou "perfil perdido"
for n in latest-mac.yml latest-mac.yml.sig "Mexerica-$PARA-arm64.zip"; do grep -q "200 GET /desktop/stable/$n" "$P/registros/servidor.log" || falhou "não pediu $n"; done
echo "PASSOU: $DE -> $PARA, reabriu sozinho, assinatura da Apple válida, perfil mantido"
