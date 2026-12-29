#!/bin/bash
# Primeira passada da 0.185.0 no Mac: assina o documento de recuperação e guia a cópia da chave antiga.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
PUBLICA_NOVA='KDH2EKbEk85ajqvjHNv6MCVu8mW1RTTh5efb27vNRvs='
DOC=saida/documento-de-recuperacao.json
trap 'echo; echo "PAROU. Não feche esta janela e avise quem está ajudando."' ERR
mkdir -p saida
clear 2>/dev/null || true
echo 'MEXERICA 0.185.0: PRIMEIRA PARTE'
echo
if [ -s "$DOC" ]; then
  echo 'A assinatura já estava feita. Vamos para a cópia da chave.'
else
  echo 'Primeiro, uma assinatura. Se o Mac pedir a senha, digite a senha deste Mac e clique em Permitir.'
  rm -f "$DOC"
  node mexerica-power/apps/desktop/scripts/mexerica/desktop-feed-recovery-sign.mjs 0 "$PUBLICA_NOVA" 0.185.0 "$DOC"
  echo 'Assinatura feita.'
fi
trap - ERR
node copia/copia-da-chave.mjs
echo
echo 'Primeira parte concluída. Pode fechar esta janela.'
