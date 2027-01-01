#!/usr/bin/env bash
# Prova descartável: o AppImage publicado no Linux do GitHub, por cima e se atualizando sozinho.
set -euo pipefail
source ensaio/prova.env
P="$PWD/prova"; mkdir -p "$P/site" "$P/publicada" "$P/registros" "$P/app"
sudo sysctl -qw kernel.apparmor_restrict_unprivileged_userns=0
sudo apt-get update -qq; sudo apt-get install -y -qq xvfb dbus-x11 imagemagick libnss3-tools libfuse2t64 binutils >/dev/null
gh release download "desktop-v$DE" --repo "$GITHUB_REPOSITORY" --dir "$P/publicada" --pattern "Mexerica-$DE-x86_64.AppImage" --pattern SHA256SUMS.txt
(cd "$P/publicada" && tr -d '\r' < SHA256SUMS.txt | grep -E " \*?Mexerica-$DE-x86_64\.AppImage$" | sha256sum --check --strict)
[ "$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$RUN" --jq '[.path, .event, .head_repository.full_name, .head_branch] | join(" ")')" = ".github/workflows/mexerica-envio-desktop.yml workflow_dispatch $GITHUB_REPOSITORY main" ]
gh run download "$RUN" --repo "$GITHUB_REPOSITORY" --pattern "desktop-release-$PARA-$RUN*" --dir "$P/baixado"
find "$P/baixado" -type f \( -name "Mexerica-$PARA-x86_64.AppImage" -o -name "Mexerica-$PARA-amd64.deb" -o -name latest-linux.yml -o -name SHA256SUMS.txt \) -exec mv {} "$P/site/" \;
(cd "$P/site" && grep -E " (Mexerica-$PARA-(x86_64\.AppImage|amd64\.deb)|latest-linux\.yml)$" SHA256SUMS.txt | sha256sum --check --strict)
grep -qx "version: $PARA" "$P/site/latest-linux.yml"
DADOS="$HOME/.config/Mexerica"; mkdir -p "$DADOS"; echo "de $DE" > "$DADOS/marcador-prova.txt"
Xvfb :77 -screen 0 1400x900x24 >/dev/null 2>&1 & export DISPLAY=:77; eval "$(dbus-launch --sh-syntax)"; sleep 2
falhou() { echo "FALHOU: $1"; import -window root "$P/registros/falha.png" || true; tail -40 "$P"/registros/app*.log || true; exit 1; }
dentro() { for m in /tmp/.mount_*; do [ -f "$m/resources/app.asar" ] && { strings "$m/resources/app.asar" | grep -oE '"version": ?"0\.18[67]\.[0-9]"' | head -1 || true; }; done; true; }
if [ "$MODO" = por-cima ]; then
  abre() { cp "$2" "$P/app/Mexerica.AppImage"; chmod +x "$P/app/Mexerica.AppImage"; setsid "$P/app/Mexerica.AppImage" --no-sandbox > "$P/registros/app-$1.log" 2>&1 & A=$!; sleep 30
    kill -0 "$A" 2>/dev/null || falhou "$1 fechou"; dentro | grep -q "$1" || falhou "dentro não é $1: $(dentro)"; import -window root "$P/registros/tela-$1.png" || true; echo "$1 aberta"; }
  abre "$DE" "$P/publicada/Mexerica-$DE-x86_64.AppImage"; kill "$A"; sleep 8; pkill -f /tmp/.mount_ || true; sleep 4; ls "$DADOS" | sort > "$P/antes"
  rm "$P/app/Mexerica.AppImage"; abre "$PARA" "$P/site/Mexerica-$PARA-x86_64.AppImage"
  [ "$(cat "$DADOS/marcador-prova.txt")" = "de $DE" ] || falhou "perfil perdido"
  [ -z "$(comm -23 "$P/antes" <(ls "$DADOS" | sort) | grep -vE 'Singleton|lock|\.tmp' || true)" ] || falhou "sumiu do perfil: $(comm -23 "$P/antes" <(ls "$DADOS" | sort))"
  echo "PASSOU: $PARA por cima da $DE no Linux, abriu e manteve o perfil"; exit 0
fi
cp ensaio/current.json ensaio/recovery.json "$P/site/"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=download.mexerica.app -addext subjectAltName=DNS:download.mexerica.app -addext extendedKeyUsage=serverAuth -keyout "$P/key.pem" -out "$P/cert.pem" 2>/dev/null
sudo cp "$P/cert.pem" /usr/local/share/ca-certificates/prova.crt; sudo update-ca-certificates >/dev/null 2>&1
mkdir -p ~/.pki/nssdb; certutil -d "sql:$HOME/.pki/nssdb" -N --empty-password 2>/dev/null || true; certutil -d "sql:$HOME/.pki/nssdb" -A -t "C,," -n prova -i "$P/cert.pem"
node ensaio/servidor.mjs "$P/site" 8443 "$P/key.pem" "$P/cert.pem" "$P/registros/servidor.log" & sleep 2
cp "$P/publicada/Mexerica-$DE-x86_64.AppImage" "$P/app/"; chmod +x "$P"/app/*; INICIO=$SECONDS
NODE_EXTRA_CA_CERTS="$P/cert.pem" NUPHOS_AUTO_UPDATE_IDLE_SECONDS=30 ELECTRON_ENABLE_LOGGING=1 setsid "$P/app/Mexerica-$DE-x86_64.AppImage" --no-sandbox '--host-resolver-rules=MAP download.mexerica.app 127.0.0.1:8443' > "$P/registros/app.log" 2>&1 &
until ls "$P/app" | grep -q "$PARA"; do [ $((SECONDS - INICIO)) -lt 600 ] || falhou "não atualizou"; sleep 3; done; echo "instalou em $((SECONDS - INICIO)) s"
until dentro | grep -q "$PARA"; do [ $((SECONDS - INICIO)) -lt 780 ] || falhou "não reabriu"; sleep 3; done; sleep 30
dentro | grep -q "$PARA" || falhou "fechou sozinho"; import -window root "$P/registros/reaberto.png" || true
(cd "$P/app" && [ "$(sha256sum < *"$PARA"*.AppImage | cut -d' ' -f1)" = "$(sha256sum < "$P/site/Mexerica-$PARA-x86_64.AppImage" | cut -d' ' -f1)" ]) || falhou "soma diferente"
[ "$(cat "$DADOS/marcador-prova.txt")" = "de $DE" ] || falhou "perfil perdido"
echo "PASSOU: $DE -> $PARA no Linux, reabriu sozinho e manteve o perfil"
