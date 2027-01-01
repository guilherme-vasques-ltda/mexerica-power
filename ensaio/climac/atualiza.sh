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
passo "sozinha, como servico"; rm -rf "$HOME/.local/share/mexerica"; anuncia 0.41.0
curl -fsS https://download.mexerica.app/cli/install.sh | sh | tail -1
export MEXERICA_API_URL=http://127.0.0.1:8080; launchctl setenv NUPHOS_AUTO_UPDATE_CHECK_SECONDS 10
"$V" agent --join ensaio 2>&1 | tail -4; U=gui/$(id -u)/computer.mexerica.agent; L=$HOME/Library/Logs/mexerica-agent.log
estado() { echo "$("$V" --version) $(launchctl print "$U" 2>/dev/null | grep -E '^\s*(state|pid|runs) =' | tr -s '\t\n' ' ') runtime: $(cat "$HOME"/.local/share/mexerica/runtime/*/.version 2>/dev/null)"; }
falhou() { estado; tail -60 "$L"; tail -30 "$E/servidor.log"; echo FALHOU; exit 1; }
I=$SECONDS; until estado | grep -q 'state = running.*runtime: 0.41.0'; do [ $((SECONDS-I)) -lt 180 ] || falhou; sleep 3; done; sleep 30; echo "sem versao nova, fica:"; estado; estado | grep -q '0.41.0 .*runtime: 0.41.0' || falhou
anuncia 0.42.0; I=$SECONDS; until "$V" --version 2>/dev/null | grep -q '0.42.0$'; do [ $((SECONDS-I)) -lt 300 ] || falhou; sleep 2; done; echo "instalou sozinha em $((SECONDS-I)) s"
sleep 25; if ! estado | grep -q 'runtime: 0.42.0'; then
  echo "--- diagnostico"; date; ps -axo pid,ppid,pgid,etime,stat,command | grep -iE 'mexerica|launchctl|host.mjs' | grep -v grep | cut -c1-220
  launchctl print "$U" | head -60; cat "$HOME"/.local/share/mexerica/*/auto-update-tried "$HOME"/.local/share/mexerica/auto-update-tried 2>/dev/null
  log show --last 2m --style compact --predicate 'process == "launchd" AND eventMessage CONTAINS "mexerica"' 2>/dev/null | tail -40 | cut -c1-260
  for q in $(pgrep -f 'mexerica update') $(pgrep launchctl); do echo "amostra $q"; sample "$q" 1 2>/dev/null | head -60; done
  echo "--- kickstart pela janela"; launchctl kickstart -k "$U"; echo "saida $?"; sleep 20; estado
fi
until estado | grep -q 'state = running.*runtime: 0.42.0'; do [ $((SECONDS-I)) -lt 420 ] || falhou; sleep 3; done; estado; sleep 60; echo "um minuto depois:"; estado; estado | grep -q '0.42.0 .*state = running.*runtime: 0.42.0' || falhou
sort "$E/servidor.log" | uniq -c | tail -20; echo SERVICO-OK
