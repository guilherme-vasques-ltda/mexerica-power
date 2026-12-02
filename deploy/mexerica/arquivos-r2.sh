#!/usr/bin/env bash
# Copia os arquivos de transferencia e as skills do RustFS da pilha para o S3
# de fora definido no .env (ARQUIVOS_*, o Cloudflare R2), ou de volta com
# --volta, e confere a copia. Nao apaga nada em nenhum dos lados.
# Passo a passo em arquivos-r2.md.
#
# Uso:
#   arquivos-r2.sh            RustFS -> R2 (dia da troca)
#   arquivos-r2.sh --volta    R2 -> RustFS (caminho de volta)
#
# Codigos de saida: 0 ok, 1 erro inesperado, 2 configuracao ou uso, 7 copia.
set -euo pipefail

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=backup/lib.sh
. "$AQUI/backup/lib.sh"

SENTIDO=ida
case ${1:-} in
  '') ;;
  --volta) SENTIDO=volta ;;
  *) falha 2 "uso: $0 [--volta]" ;;
esac
PILHA_DIR=${PILHA_DIR:-$HOME/mexerica-power/deploy/compose}
precisa docker jq
[ -f "$PILHA_DIR/docker-compose.yml" ] || falha 2 "nao achei a pilha em PILHA_DIR=$PILHA_DIR"

JSON=$(dc config --format json) || falha 2 "docker compose config falhou"
[ -z "$(dc ps -q backend)" ] ||
  falha 2 "o backend esta rodando; pare antes com: docker compose stop backend (um arquivo enviado durante a copia ficaria de fora)"
RUSTFS=$(dc ps -q rustfs)
[ -n "$RUSTFS" ] || falha 2 "o rustfs nao esta rodando; suba com: docker compose up -d --wait rustfs"
lojas "$JSON" || falha 2 "nao achei na receita onde o backend guarda os arquivos"
[ ${#LOJAS_FORA[@]} -gt 0 ] ||
  falha 2 "ARQUIVOS_S3_ENDPOINT esta vazio no .env: nao ha bucket de fora para copiar (veja arquivos-r2.md)"
remoto_s3 rustfs http://rustfs:9000 us-east-1 \
  "$(jq -r '.services.rustfs.environment.RUSTFS_ACCESS_KEY // ""' <<<"$JSON")" \
  "$(jq -r '.services.rustfs.environment.RUSTFS_SECRET_KEY // ""' <<<"$JSON")"

for loja in "${LOJAS_FORA[@]}"; do
  local_bucket=${LOJA_BUCKET[$loja]}
  if [ "$SENTIDO" = ida ]; then
    de=rustfs:$local_bucket para=$loja:${LOJA_BUCKET[$loja]}
  else
    de=$loja:${LOJA_BUCKET[$loja]} para=rustfs:$local_bucket
  fi
  log "copiando $loja: $de -> $para"
  rclone_docker "$RUSTFS" -- copy "$de" "$para" || falha 7 "a copia de $loja falhou; nada foi apagado, rode de novo"
  rclone_docker "$RUSTFS" -- check "$de" "$para" --one-way ||
    falha 7 "a copia de $loja nao confere; nada foi apagado, rode de novo"
done
log "copia conferida. Siga o passo a passo em arquivos-r2.md"
