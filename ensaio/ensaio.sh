#!/usr/bin/env bash
# Ensaio com chaves de teste, num Mac descartável. Nada daqui é real.
set -euo pipefail
J="$RUNNER_TEMP/janela"; K="$J/copia"; T="$RUNNER_TEMP/teste"; mkdir -p "$K" "$T/cofre" "$HOME/Downloads"
cp ensaio/kit/*.mjs "$K/"; cp ensaio/janela/* "$J/"; node -v
mkdir -p "$J/mexerica-power/apps/desktop"; cp -R apps/desktop/{scripts,electron,package.json} "$J/mexerica-power/apps/desktop/"
curl -fsSL -o "$T/age.tgz" https://github.com/FiloSottile/age/releases/download/v1.3.1/age-v1.3.1-darwin-arm64.tar.gz
echo "01120ea2cbf0463d4c6bd767f99f3271bbed1cdc8a9aa718a76ba1fe4f01998b  $T/age.tgz" | shasum -a 256 -c
tar xzf "$T/age.tgz" -C "$K"
"$K/age/age-keygen" -o "$T/certa.txt" 2>/dev/null; "$K/age/age-keygen" -o "$T/errada.txt" 2>/dev/null
"$K/age/age-keygen" -y "$T/certa.txt" > "$K/recuperacao.pub"
export J K T
node <<'J'
const c=require('crypto'),f=require('fs'),{J,K,T}=process.env
const p=c.generateKeyPairSync('ed25519')
f.writeFileSync(T+'/item',Buffer.from(p.privateKey.export({type:'pkcs8',format:'pem'})).toString('base64'))
const pub=p.publicKey.export({type:'spki',format:'der'}).subarray(12).toString('base64')
const h=c.createHash('sha256').update(f.readFileSync(K+'/recuperacao.pub')).digest('hex').slice(0,16)
const D=J+'/mexerica-power/apps/desktop/',nova=c.generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).subarray(12).toString('base64')
for(const x of ['scripts/mexerica/release-signature.mjs','electron/mexerica/release-signing.ts'])f.writeFileSync(D+x,f.readFileSync(D+x,'utf8').replaceAll('iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw=',pub))
f.writeFileSync(D+'electron/mexerica/desktop-feed-trust.json',JSON.stringify({publicKey:nova,bridgeVersion:'0.185.0'}))
f.writeFileSync(J+'/primeira.sh',f.readFileSync(J+'/primeira.sh','utf8').replace(/PUBLICA_NOVA='[^']+'/,"PUBLICA_NOVA='"+nova+"'"))
f.mkdirSync(J+'/anuncios');const soma=[]
for(const n of ['latest-mac.yml','latest.yml','latest-linux.yml']){const b='version: 0.185.0\nfiles: []\n# '+n+'\n';f.writeFileSync(J+'/anuncios/'+n,b);soma.push(c.createHash('sha256').update(b).digest('hex')+'  '+n)}
f.writeFileSync(J+'/anuncios/SHA256SUMS.txt',soma.join('\n')+'\n')
for(const n of ['guardar-chave-antiga','conferir-copia'])f.writeFileSync(K+'/'+n+'.mjs',f.readFileSync(K+'/'+n+'.mjs','utf8').replace(/iN5D[^']+/,pub).replace('c6deafc4abc5541f',h))
J
security create-keychain -p teste ensaio.keychain; security set-keychain-settings -lut 3600 ensaio.keychain; security unlock-keychain -p teste ensaio.keychain
security list-keychains -d user -s ensaio.keychain $(security list-keychains -d user | tr -d '"')
security add-generic-password -s mexerica-release-signing -a mexerica-release -w "$(cat "$T/item")" -T /usr/bin/security ensaio.keychain
security set-generic-password-partition-list -s mexerica-release-signing -a mexerica-release -S apple-tool:,apple: -k teste ensaio.keychain > /dev/null
cat > "$T/pessoa.exp" <<'X'
# Faz o papel da pessoa num Terminal de verdade. A pasta cofre faz o papel do 1Password.
set timeout 60
set modo [lindex $argv 0]
proc cofre {} { global env; exec sh -c {cp "$(find "$TMPDIR" -maxdepth 2 -name chave-antiga-desktop.age -path '*copia-da-chave-*' | head -1)" "$T/cofre/"} }
spawn bash $env(J)/primeira.sh
expect "para começar." { sleep 1; send "\r" } timeout { exit 9 }
if {$modo eq "negado"} { expect "PAROU" ; catch {expect eof}; exit 0 }
expect "volte aqui e aperte Enter." { cofre; send "\r" } timeout { exit 9 }
if {$modo eq "certo"} { expect "aperte Enter." { send "\r" }; expect "Não achei" }
expect "terminar de baixar, aperte Enter." { exec sh -c {cp "$T/cofre/chave-antiga-desktop.age" "$HOME/Downloads/"}
  if {$modo eq "trocado"} { exec sh -c {printf x >> "$HOME/Downloads/chave-antiga-desktop.age"} }
  send "\r" } timeout { exit 9 }
if {$modo eq "certo"} { expect "Depois de copiar, aperte Enter." { exec sh -c {pbcopy < "$T/errada.txt"}; send "\r" }; expect "Não abriu" }
expect "Depois de copiar, aperte Enter." { exec sh -c {(echo; cat "$T/certa.txt") | pbcopy}; send "\r" } timeout { exit 9 }
expect { "TUDO CERTO" {} "PAROU" {} timeout { exit 9 } }
catch {expect eof}
catch wait r
exit [lindex $r 3]
X
sobras() { [ -z "$(pbpaste)" ] || { echo "SOBROU na área de transferência"; exit 1; }
  [ -z "$(find "$TMPDIR" -maxdepth 1 -name 'copia-da-chave-*')" ] || { echo "SOBROU pasta"; exit 1; }; }
echo "=================== CAMINHO CERTO, com dois enganos no meio"
expect "$T/pessoa.exp" certo | tee "$T/tela.txt"
grep -q 'TUDO CERTO' "$T/tela.txt"; sobras
[ -z "$(ls "$HOME/Downloads" | grep chave-antiga || true)" ] || { echo "SOBROU em Downloads"; exit 1; }
"$K/age/age" -d -i "$T/certa.txt" "$T/cofre/chave-antiga-desktop.age" | tr -d '\n' | cmp - "$T/item" && echo "PASSOU: a cópia guardada é idêntica à chave do chaveiro"
if grep -qF -e "$(cut -c1-24 "$T/item")" -e "$(grep AGE-SECRET "$T/certa.txt" | cut -c1-30)" "$T/tela.txt"; then echo "VAZOU na tela"; exit 1; else echo "PASSOU: nenhuma chave apareceu na tela"; fi
[ -s "$J/saida/documento-de-recuperacao.json" ]; SOMA=$(shasum "$J/saida/documento-de-recuperacao.json")
echo "=================== SEGUNDA PARTE"
bash "$J/segunda.sh" | tee "$T/s2.txt"; grep -q 'PRONTO: três' "$T/s2.txt"; [ "$(jq '.assinaturas|length' "$J/saida/assinaturas.json")" = 3 ]
bash "$J/segunda.sh" | grep 'já estavam feitas' && echo "PASSOU: segunda parte"
echo "=================== ARQUIVO BAIXADO DIFERENTE"
expect "$T/pessoa.exp" trocado | tee "$T/t2.txt" || true
grep -q 'não é igual' "$T/t2.txt"; sobras; rm -f "$HOME/Downloads"/chave-antiga*; [ "$SOMA" = "$(shasum "$J/saida/documento-de-recuperacao.json")" ]; grep -q "já estava feita" "$T/t2.txt"; echo "PASSOU: arquivo trocado recusado, e repetir não assina de novo"
echo "=================== CHAVEIRO SEM O ITEM"
security delete-generic-password -s mexerica-release-signing -a mexerica-release ensaio.keychain > /dev/null
expect "$T/pessoa.exp" negado | tee "$T/t3.txt" || true
grep -q 'Não consegui criar' "$T/t3.txt"; sobras; echo "PASSOU: sem a chave, para e não deixa nada"
