#!/bin/bash
# Segunda passada da 0.185.0 no Mac: assina os três anúncios da montagem. Não publica nada.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
clear 2>/dev/null || true
echo 'MEXERICA 0.185.0: SEGUNDA PARTE'
echo
[ -s anuncios/SHA256SUMS.txt ] || { echo 'PAROU. Os arquivos ainda não chegaram. Avise quem está ajudando.'; exit 1; }
if [ -s saida/assinaturas.json ]; then echo 'As assinaturas já estavam feitas. Pode fechar esta janela.'; exit 0; fi
echo 'Se o Mac pedir a senha, digite a senha deste Mac e clique em Permitir.'
node assinar-anuncios.mjs mexerica-power/apps/desktop anuncios 0.185.0 anuncios/SHA256SUMS.txt saida/assinaturas.json ||
  { echo; echo 'PAROU. Não feche esta janela e avise quem está ajudando.'; exit 1; }
echo
echo 'Segunda parte concluída. Pode fechar esta janela.'
