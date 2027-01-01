#!/bin/bash
# CLI 0.42.0 no Mac do dono, um comando: assina os programas de Mac, confere e assina os anúncios. Não publica nada.
#   bash cli.sh
# Só para ensaio: ENSAIO_IDENTIDADE=<certificado de teste>.
set -euo pipefail
umask 022
cd "$(dirname "$0")/cli"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
VERSAO=0.42.0
parou() { echo; echo "PAROU. $1 Nada foi publicado. Não feche esta janela e avise quem está ajudando."; exit 1; }
clear 2>/dev/null || true
echo "MEXERICA: ASSINAR A CLI $VERSAO"
echo
if [ -s saida/assinaturas.json ]; then echo 'TUDO CERTO. Esta parte já estava feita. Pode fechar esta janela.'; exit 0; fi
mkdir -p saida
rm -f saida/*.parcial
shasum -a 256 -c esperado.txt > saida/registro.txt 2>&1 || parou 'Algum arquivo não chegou inteiro.'
# O certificado fica num chaveiro separado, que pode estar trancado e ter senha própria. Abre antes de assinar e tranca de volta no fim.
aberto() { [ "$(osascript -l JavaScript estado-chaveiro.js "$1" 2>> saida/registro.txt)" = aberto ]; }
CHAVEIROS=$(security list-keychains -d user | sed -E 's/^ *"(.*)" *$/\1/' | sort -u | while IFS= read -r k; do
  if security find-identity -p codesigning "$k" 2>/dev/null | grep -F "${ENSAIO_IDENTIDADE:-\"Developer ID Application:}" > /dev/null; then echo "$k"; fi; done)
[ -n "$CHAVEIROS" ] || parou 'Não achei o certificado da Apple neste Mac.'
[ "$(wc -l <<< "$CHAVEIROS" | tr -d ' ')" = 1 ] || parou 'O certificado da Apple está em mais de um chaveiro.'
NOME=$(basename "$CHAVEIROS" | sed 's/\.keychain.*//')
if ! aberto "$CHAVEIROS"; then
  echo "O certificado da Apple fica no chaveiro $NOME, que está trancado."
  echo "Digite a senha do chaveiro $NOME e aperte Enter. Ela não aparece enquanto você digita."
  echo 'Se você não lembra de uma senha só para ele, tente a senha deste Mac.'
  trap 'security lock-keychain "$CHAVEIROS"' EXIT
  for t in 1 2 3; do
    echo
    security unlock-keychain "$CHAVEIROS" || true
    if aberto "$CHAVEIROS"; then break; fi
    [ $t = 3 ] && parou "A senha não abriu o chaveiro $NOME. Nada foi assinado."
    echo 'Essa senha não abriu o chaveiro. Tente de novo.'
  done
  echo; echo 'Chaveiro aberto.'; echo
fi
echo '1 de 3. Assinando os programas. Leva alguns minutos.'
echo "Se uma janela pedir a senha do chaveiro $NOME, use a senha dele e clique em Permitir Sempre."
bash assinar-cli-mac.sh "$PWD" "$VERSAO" >> saida/registro.txt 2>&1 || parou 'A assinatura dos programas não terminou.'
echo
echo '2 de 3. Conferindo os programas assinados.'
bash conferir-mac-assinado.sh "$VERSAO" >> saida/registro.txt 2>&1 || parou 'A conferência achou um problema.'
echo
echo '3 de 3. Assinando os anúncios. Se o Mac pedir a senha, agora é a senha deste Mac. Clique só em Permitir.'
node assinar-anuncios-cli.mjs publicar install.sh "$VERSAO" saida/assinaturas.json >> saida/registro.txt 2>&1 || parou 'A assinatura dos anúncios não terminou.'
echo
echo 'TUDO CERTO. A CLI está assinada. Pode fechar esta janela.'
