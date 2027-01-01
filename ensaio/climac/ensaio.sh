#!/bin/bash
# Ensaia cli.sh num Mac descartavel, com certificado e chave de release feitos aqui.
set -euo pipefail
LAB=$1 OUT=$2 AQUI=$(cd "$(dirname "$0")" && pwd)
cd "$AQUI"
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Ensaio de assinatura" -keyout k.pem -out c.pem \
  -config <(printf '[req]\ndistinguished_name=d\nx509_extensions=e\n[d]\n[e]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n') 2>/dev/null
P=$(uuidgen)
/usr/bin/openssl pkcs12 -export -inkey k.pem -in c.pem -out c.p12 -passout "pass:$P"
security create-keychain -p "$P" ensaio.keychain-db
security set-keychain-settings ensaio.keychain-db
security unlock-keychain -p "$P" ensaio.keychain-db
# O certificado fica num chaveiro separado, com senha propria, como no Mac do dono.
P2=$(uuidgen)
security create-keychain -p "$P2" mexerica-ensaio.keychain-db
security set-keychain-settings mexerica-ensaio.keychain-db
security unlock-keychain -p "$P2" mexerica-ensaio.keychain-db
security import c.p12 -k mexerica-ensaio.keychain-db -P "$P" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple: -s -k "$P2" mexerica-ensaio.keychain-db >/dev/null
security list-keychains -d user -s ensaio.keychain-db login.keychain-db mexerica-ensaio.keychain-db
security default-keychain -d user -s ensaio.keychain-db
sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain c.pem
node -e 'const c=require("crypto"),f=require("fs");const k=c.generateKeyPairSync("ed25519");f.writeFileSync("priv.b64",Buffer.from(k.privateKey.export({format:"pem",type:"pkcs8"})).toString("base64"),{mode:0o600});f.writeFileSync("pub.b64",k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("base64"))'
security add-generic-password -s mexerica-release-signing -a mexerica-release -w "$(cat priv.b64)" -T /usr/bin/security ensaio.keychain-db
python3 trocar-chave.py "$LAB/cli/release-signature.mjs" "$(cat pub.b64)"
export ENSAIO_IDENTIDADE=$(/usr/bin/openssl x509 -in c.pem -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')
CH="$HOME/Library/Keychains/mexerica-ensaio.keychain-db"
cd "$LAB/cli"
rm -f esperado.txt; find . -type f ! -name esperado.txt | sort | xargs shasum -a 256 > /tmp/esperado.txt; mv /tmp/esperado.txt esperado.txt
estado() { osascript -l JavaScript estado-chaveiro.js "$CH"; }
quer() { [ "$(estado)" = "$1" ] || { echo "ERRO: chaveiro $(estado), esperava $1"; exit 1; }; echo "chaveiro $1"; }
# Roda cli.sh num terminal de verdade e responde cada pedido de senha com a proxima da lista.
cat > /tmp/roda.py <<'X'
import os, pty, select, sys, time
senhas, tela, fim = [s.encode() for s in sys.argv[2:]], b'', time.time() + 240
pid, fd = pty.fork()
if pid == 0: os.execvp('bash', ['bash', '../cli.sh'])
visto = 0
while time.time() < fim:
    if select.select([fd], [], [], 1)[0]:
        try: parte = os.read(fd, 4096)
        except OSError: break
        if not parte: break
        tela += parte
    if tela.count(b'password to unlock') > visto:
        visto += 1
        if visto > len(senhas): os.kill(pid, 9); print('pediu senha a mais'); sys.exit(7)
        time.sleep(1); os.write(fd, senhas[visto - 1] + b'\n')
else: os.kill(pid, 9); print('PRESO')
open(sys.argv[1], 'wb').write(tela.replace(b'\r', b''))
if visto != len(senhas): print('pediu menos senhas'); sys.exit(9)
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))
X
quer aberto; security lock-keychain "$CH"; quer trancado
echo "## arquivo estragado"; cp install.sh /tmp/bom.sh; echo x >> install.sh
if bash ../cli.sh > /tmp/t1.txt; then echo "ACEITOU ARQUIVO RUIM"; exit 1; fi; grep PAROU /tmp/t1.txt; cp /tmp/bom.sh install.sh; [ ! -e saida/assinaturas.json ]
echo "## tres senhas erradas"; if python3 /tmp/roda.py /tmp/t2.txt errada1 errada2 errada3; then echo "ACEITOU SENHA RUIM"; exit 1; else echo "saida $?"; fi; cat /tmp/t2.txt; grep -q PAROU /tmp/t2.txt; [ ! -e publicar ]; quer trancado
echo "## uma errada e a certa"; python3 /tmp/roda.py /tmp/t3.txt errada "$P2" || { cat /tmp/t3.txt; tail -40 saida/registro.txt; exit 1; }; cat /tmp/t3.txt; grep -q 'TUDO CERTO' /tmp/t3.txt; quer trancado
mkdir -p "$OUT/janela"; cp /tmp/t2.txt "$OUT/janela/tela-senha-errada.txt"; cp /tmp/t3.txt "$OUT/janela/tela.txt"; cp saida/registro.txt saida/assinaturas.json "$AQUI/pub.b64" publicar/*.sha256 "$OUT/janela/"
grep -c '^PASS' saida/registro.txt; if grep '^FAIL' saida/registro.txt; then exit 1; fi
echo "## de novo, sem pedir senha"; bash ../cli.sh < /dev/null | grep 'já estava feita'
echo "## chaveiro ja aberto, sem pedir senha"; rm saida/assinaturas.json; security unlock-keychain -p "$P2" "$CH"; bash ../cli.sh < /dev/null > /tmp/t4.txt || { cat /tmp/t4.txt; tail -40 saida/registro.txt; exit 1; }; grep 'TUDO CERTO' /tmp/t4.txt; if grep trancado /tmp/t4.txt; then exit 1; fi; quer aberto
for s in "$(cat "$AQUI/priv.b64")" "$P" "$P2"; do if grep -qF "$s" saida/registro.txt /tmp/t[1-4].txt; then echo "SEGREDO NA TELA"; exit 1; fi; done
echo ENSAIO-JANELA-OK
