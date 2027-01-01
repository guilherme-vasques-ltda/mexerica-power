#!/bin/bash
# 0.41.0 -> 0.42.0 num Mac descartavel: certificado e chave de release de teste, site de mentira neste computador.
#   atualiza.sh <pasta assinada no ensaio> <unsigned 0.41.0>
set -euo pipefail
LAB=$1 V41=$2 A=$(cd "$(dirname "$0")" && pwd); E=$RUNNER_TEMP/site; mkdir -p "$E/bucket/cli"; PUB=$(cat "$A/pub.b64")
export ENSAIO_IDENTIDADE=$(/usr/bin/openssl x509 -in "$A/c.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')
passo() { echo; echo "### $*"; }
site() { # <versao> <pasta com os pacotes sem assinatura>
  local v=$1 t=$RUNNER_TEMP/t-$1 f d; mkdir -p "$t/mac" "$t/saida"; cp -r "$LAB/cli/linux" "$LAB"/cli/*.sh "$LAB"/cli/*.mjs "$t/"; cp "$2"/*-unsigned.tar.gz "$t/mac/"
  python3 "$A/trocar-chave.py" "$t/install.sh" "$PUB" >/dev/null
  for f in "$t"/mac/cli-*.tar.gz; do d=$(mktemp -d); tar -xzf "$f" -C "$d"; for b in "$d"/*; do python3 "$A/trocar-chave.py" "$b" "$PUB" >/dev/null; done; COPYFILE_DISABLE=1 tar --no-xattrs -czf "$f" -C "$d" mexerica nuphos; done
  (cd "$t" && bash assinar-cli-mac.sh "$t" "$v" | tail -1 && node assinar-anuncios-cli.mjs publicar install.sh "$v" saida/assinaturas.json)
  mkdir -p "$E/bucket/cli/v$v"; cp "$t"/publicar/* "$t/install.sh" "$E/bucket/cli/v$v/"; cp "$t/install.sh" "$E/bucket/cli/install.sh"
  node -e 'const f=require("fs"),[,b,j]=process.argv;for(const [n,a] of Object.entries(JSON.parse(f.readFileSync(j)).assinaturas))if(n!=="cli/latest"){f.writeFileSync(b+"/"+n+".sig",a.sig);f.writeFileSync(b+"/"+n+".sshsig",a.sshsig)}' "$E/bucket" "$t/saida/assinaturas.json"
}
anuncia() { printf '%s\n' "$1" > "$E/bucket/cli/latest"; echo "$1" > "$E/ultima"; node -e 'const f=require("fs"),[,b,j]=process.argv,a=JSON.parse(f.readFileSync(j)).assinaturas["cli/latest"];f.writeFileSync(b+"/cli/latest.sig",a.sig);f.writeFileSync(b+"/cli/latest.sshsig",a.sshsig)' "$E/bucket" "$RUNNER_TEMP/t-$1/saida/assinaturas.json"; }
passo "as duas versoes, assinadas com a chave e o certificado de teste"; site 0.41.0 "$V41"; site 0.42.0 "$LAB/cli/mac"; anuncia 0.41.0
passo "site de mentira"
cd "$E"; /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=ca-ensaio -keyout ca.key -out ca.crt 2>/dev/null
/usr/bin/openssl req -newkey rsa:2048 -nodes -subj /CN=download.mexerica.app -keyout s.key -out s.csr 2>/dev/null
/usr/bin/openssl x509 -req -in s.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 2 -extfile <(printf 'subjectAltName=DNS:download.mexerica.app\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n') -out s.crt 2>/dev/null
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ca.crt; echo '127.0.0.1 download.mexerica.app' | sudo tee -a /etc/hosts >/dev/null
sudo "$(command -v node)" "$A/servidor.mjs" "$E" > "$E/servidor.log" 2>&1 & sleep 3
export CURL_CA_BUNDLE=$E/ca.crt; V=$HOME/.local/share/mexerica/bin/mexerica
passo "instalar a 0.41.0"; curl -fsS https://download.mexerica.app/cli/install.sh | sh | tail -1; "$V" --version | grep -q '0.41.0$'
passo "pacote adulterado e recusado"; anuncia 0.42.0; case $(uname -m) in arm64) p=nuphos-aarch64-apple-darwin.tar.gz;; *) p=nuphos-x86_64-apple-darwin.tar.gz;; esac; P=$E/bucket/cli/v0.42.0/$p; cp "$P" bom.tgz; printf x >> "$P"
"$V" update > ad.txt 2>&1 && { cat ad.txt; echo ACEITOU; exit 1; }; cat ad.txt; grep -q 'checksum mismatch' ad.txt; "$V" --version | grep -q '0.41.0$'; cp bom.tgz "$P"
passo "atualizar pelo comando"; "$V" update; "$V" --version | grep -q '0.42.0$'; "${V%mexerica}nuphos" --version | grep -q '0.42.0$'; "$V" update | tee de-novo.txt; grep -q 'up to date' de-novo.txt; codesign --verify --strict "$V"; echo COMANDO-OK
export MEXERICA_API_URL=http://127.0.0.1:8080; launchctl setenv NUPHOS_AUTO_UPDATE_CHECK_SECONDS 10
U=gui/$(id -u)/computer.mexerica.agent; L=$HOME/Library/Logs/mexerica-agent.log; PL=$HOME/Library/LaunchAgents/computer.mexerica.agent.plist; ruim=0
estado() { echo "$("$V" --version) $(launchctl print "$U" 2>/dev/null | grep -E '^	(state|pid|runs) =' | tr -s '\t\n' ' ') runtime: $(cat "$HOME"/.local/share/mexerica/runtime/*/.version 2>/dev/null)"; }
ate() { local t=$1 f=$SECONDS; shift; until estado | grep -q "$@"; do [ $((SECONDS-f)) -lt "$t" ] || return 1; sleep 3; done; }
servico() { # <nome> <de> <para> <entrou-agora|depois-de-reiniciar>
  passo "servico: $1, $2 -> $3, $4"; launchctl bootout "$U" 2>/dev/null || true; sleep 3; rm -rf "$HOME/.local/share/mexerica"; : > "$L"; anuncia "$2"
  curl -fsS https://download.mexerica.app/cli/install.sh | NUPHOS_VERSION=$2 sh | tail -1; "$V" agent --join ensaio 2>&1 | tail -2
  ate 180 "state = running.*runtime: $2" || { echo "$1: nem ligou"; ruim=1; return; }
  if [ "$4" = depois-de-reiniciar ]; then launchctl bootout "$U"; sleep 4; launchctl bootstrap "gui/$(id -u)" "$PL"; ate 60 'state = running' || true; fi
  sleep 25; echo "antes: $(estado)"; anuncia "$3"; local I=$SECONDS
  if ate 150 "$3 .*state = running.*runtime: $3"; then echo "trocou e voltou em $((SECONDS-I)) s: $(estado)"; sleep 45; echo "depois: $(estado)"; echo "SERVICO-OK $1"
  else echo "nao voltou: $(estado)"; ps -axo pid,ppid,etime,command | grep -E 'mexerica( |$)|host.mjs' | grep -v grep | cut -c1-200; echo "SERVICO-PRESO $1"; [ "$1" = conhecido ] || ruim=1; fi
}
servico login 0.41.0 0.42.0 depois-de-reiniciar
servico conhecido 0.41.0 0.42.0 entrou-agora
if [ -n "${CONSERTO:-}" ]; then
  n=$RUNNER_TEMP/v429; mkdir -p "$n"; cp "$LAB"/cli/mac/* "$n/"
  for f in "$n"/cli-*.tar.gz; do d=$(mktemp -d); tar -xzf "$f" -C "$d"; for b in "$d"/*; do python3 -c 'import sys;p=sys.argv[1];b=open(p,"rb").read();print(b.count(b"0.42.0"));open(p,"wb").write(b.replace(b"0.42.0",b"0.42.9"))' "$b"; done; COPYFILE_DISABLE=1 tar --no-xattrs -czf "$f" -C "$d" mexerica nuphos; done
  site 0.42.9 "$n"; servico conserto 0.42.0 0.42.9 entrou-agora; servico conserto-login 0.42.0 0.42.9 depois-de-reiniciar
fi
[ $ruim = 0 ] && echo SERVICOS-OK
