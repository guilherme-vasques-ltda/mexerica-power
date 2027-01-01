#!/bin/bash
# A CLI publicada, vista de fora: nada aqui troca arquivo, chave ou assinatura.
set -euo pipefail
A=$(cd "$(dirname "$0")" && pwd); E=$RUNNER_TEMP/site; mkdir -p "$E/bucket"; cd "$E"; V=$HOME/.local/share/mexerica/bin/mexerica; ruim=0
SO=$(uname -s); SITE=https://download.mexerica.app/cli
passo() { echo; echo "### $*"; }
passo "origem"; c=$(curl -s -o /dev/null -w '%{http_code}' $SITE/latest || true); echo "site publico respondeu $c"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=ca -keyout ca.key -out ca.crt 2>/dev/null
/usr/bin/openssl req -newkey rsa:2048 -nodes -subj /CN=download.mexerica.app -keyout s.key -out s.csr 2>/dev/null
/usr/bin/openssl x509 -req -in s.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 2 -extfile <(printf 'subjectAltName=DNS:download.mexerica.app\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n') -out s.crt 2>/dev/null
if [ "$c" = 200 ]; then echo "ORIGEM publico"; else
  echo "ORIGEM copia do site publico, com as assinaturas de verdade"
  while read -r f; do mkdir -p "bucket/$(dirname "$f")"; curl -fsS --retry 5 --retry-all-errors -o "bucket/$f" "$ESPELHO/$f"; done < "$A/lista.txt"
  if [ $SO = Darwin ]; then sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ca.crt; (cd bucket && shasum -a 256 -c "$A/somas.txt" | grep -vc OK || true)
  else sudo cp ca.crt /usr/local/share/ca-certificates/ensaio.crt; sudo update-ca-certificates >/dev/null 2>&1; (cd bucket && sha256sum -c --quiet "$A/somas.txt"); fi
  echo '127.0.0.1 download.mexerica.app' | sudo tee -a /etc/hosts >/dev/null; [ $SO = Linux ] || export CURL_CA_BUNDLE=$E/ca.crt
fi
echo 0.42.0 > ultima; sudo "$(command -v node)" "$A/servidor.mjs" "$E" > servidor.log 2>&1 & sleep 3
[ "$(curl -fsS $SITE/latest)" = 0.42.0 ] && echo "anuncio: 0.42.0"
assinada() { [ $SO = Darwin ] || return 0; codesign --verify --strict "$1"; codesign -dvv "$1" 2>&1 | grep -E '^(Identifier|TeamIdentifier|Authority=Developer)' ; }
passo "instalacao limpa"; curl -fsS $SITE/install.sh | sh | tail -1; "$V" --version | grep -q '0.42.0$'; assinada "$V"; echo LIMPA-OK
passo "0.41.0 atualiza pelo comando"; rm -rf "$HOME/.local/share/mexerica"; curl -fsS $SITE/install.sh | NUPHOS_VERSION=0.41.0 sh | tail -1; "$V" --version | grep -q '0.41.0$'
"$V" update; "$V" --version | grep -q '0.42.0$'; "$V" update | grep 'up to date'; assinada "$V" >/dev/null; echo COMANDO-OK
export MEXERICA_API_URL=http://127.0.0.1:8080
if [ $SO = Darwin ]; then
  launchctl setenv NUPHOS_AUTO_UPDATE_CHECK_SECONDS 10; U=gui/$(id -u)/computer.mexerica.agent; PL=$HOME/Library/LaunchAgents/computer.mexerica.agent.plist
  para() { launchctl bootout "$U" 2>/dev/null || true; }; recarrega() { launchctl bootout "$U"; sleep 4; launchctl bootstrap "gui/$(id -u)" "$PL"; }; reinicia() { launchctl kickstart -k "$U"; }
  vivo() { launchctl print "$U" 2>/dev/null | grep -E '^	(state|pid|runs) =' | tr -s '\t\n' ' '; }
else
  sudo loginctl enable-linger "$USER"; export XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus; sleep 3; S=mexerica-agent.service
  systemctl --user set-environment NUPHOS_AUTO_UPDATE_CHECK_SECONDS=10
  para() { systemctl --user disable --now $S 2>/dev/null || true; }; recarrega() { systemctl --user restart $S; }; reinicia() { systemctl --user restart $S; }
  vivo() { systemctl --user show $S -p SubState,MainPID,NRestarts | tr '\n' ' ' | sed 's/SubState=/state = /'; }
fi
estado() { echo "$("$V" --version) $(vivo) runtime: $(cat "$HOME"/.local/share/mexerica/runtime/*/.version 2>/dev/null)"; }
ate() { local t=$1 f=$SECONDS; shift; until estado | grep -q "$@"; do [ $((SECONDS-f)) -lt "$t" ] || return 1; sleep 3; done; }
BOM='0.42.0 .*state = running.*runtime: 0.42.0'
comeca() { para; sleep 3; pkill -f 'mexerica update' || true; rm -rf "$HOME/.local/share/mexerica"; echo "$1" > ultima
  curl -fsS $SITE/install.sh | NUPHOS_VERSION=$1 sh | tail -1; "$V" agent --join ensaio 2>&1 | tail -1; ate 240 "state = running.*runtime: $1" || { estado; echo "NAO LIGOU"; exit 1; }; }
firme() { sleep 40; echo "40 s depois: $(estado)"; estado | grep -q "$BOM"; }
passo "0.42.0 nova, como servico"; comeca 0.42.0; firme && echo SERVICO-NOVO-OK || ruim=1
passo "0.41.0 como servico, depois de novo login"; comeca 0.41.0; recarrega; ate 60 'state = running'; sleep 20; echo "antes: $(estado)"; echo 0.42.0 > ultima; I=$SECONDS
if ate 180 "$BOM"; then echo "trocou em $((SECONDS-I)) s"; firme && echo SERVICO-LOGIN-OK || ruim=1; else estado; echo SERVICO-LOGIN-FALHOU; ruim=1; fi
recem() { passo "recem-conectado: 0.41.0, sem reiniciar; saida testada: $1"; comeca 0.41.0; sleep 20; echo 0.42.0 > ultima
  if ate 100 "$BOM"; then echo "RECEM-SOZINHO-OK: $(estado)"; return; fi
  echo "preso: $(estado)"; "$1"; if ate 180 "$BOM" && firme; then echo "RECEM-RESOLVE $1"; else estado; echo "RECEM-NAO-RESOLVE $1"; ruim=1; fi
  ps -axo pid,ppid,etime,command | grep -E 'mexerica (update|agent)|host.mjs' | grep -v grep | cut -c1-170 || true; }
recem reinicia; recem recarrega; para
[ $ruim = 0 ] && echo FORA-OK
