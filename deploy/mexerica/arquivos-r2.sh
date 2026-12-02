#!/usr/bin/env bash
# Troca de armazenamento dos arquivos de transferencia e das skills entre o
# RustFS da pilha e o S3 de fora definido no .env (ARQUIVOS_*, o Cloudflare R2).
# Copia sem trocar objeto que ja exista no destino e confere a copia. Nao apaga
# nada em nenhum dos lados. Passo a passo em arquivos-r2.md.
#
# Uso:
#   arquivos-r2.sh --comecar     marca a troca em andamento (o backup para de rodar)
#   arquivos-r2.sh               copia RustFS -> R2 (dia da troca)
#   arquivos-r2.sh --volta       copia R2 -> RustFS (caminho de volta)
#   arquivos-r2.sh --concluir    confere o backend que subiu e tira a marca
#   ... --substituir-colisoes    mostra as colisoes e, so com SUBSTITUIR digitado, troca no destino
#
# Toda acao pega a mesma trava do backup e da restauracao (backup.conf): com um
# backup rodando, para com erro antes de marcar ou copiar qualquer coisa.
#
# Codigos de saida: 0 ok, 1 erro inesperado, 2 configuracao ou uso, 7 copia,
# 8 colisao (objeto com conteudo diferente ja no destino; nada foi trocado).
set -euo pipefail

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=backup/lib.sh
. "$AQUI/backup/lib.sh"

ACAO=ida SUBSTITUIR=0
for argumento in "$@"; do
  case $argumento in
    --comecar) ACAO=comecar ;;
    --volta) ACAO=volta ;;
    --concluir) ACAO=concluir ;;
    --substituir-colisoes) SUBSTITUIR=1 ;;
    *) falha 2 "uso: $0 [--comecar | --volta | --concluir] [--substituir-colisoes]" ;;
  esac
done
case $ACAO in ida | volta) ;; *) [ "$SUBSTITUIR" = 0 ] || falha 2 "--substituir-colisoes so vale na copia" ;; esac
carregar_config
precisa docker jq flock
preparar_pastas
travar || falha 2 "um backup ou uma restauracao esta rodando; espere terminar e rode de novo. Nada foi alterado"
[ -f "$PILHA_DIR/docker-compose.yml" ] || falha 2 "nao achei a pilha em PILHA_DIR=$PILHA_DIR"
MARCA=$PILHA_DIR/$MARCA_TROCA

# Desde quando, sem conteiner do backend, esta maquina conta a espera dos
# enderecos assinados (veja abaixo).
SEM_BACKEND=$ESTADO_DIR/sem-backend-desde

if [ "$ACAO" = comecar ]; then
  rm -f "$SEM_BACKEND"
  printf 'troca de armazenamento comecada em %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$MARCA"
  log "troca marcada em $MARCA; o backup nao roda ate o --concluir"
  exit 0
fi
[ -f "$MARCA" ] || falha 2 "a troca nao foi marcada; rode antes: $0 --comecar (veja arquivos-r2.md)"
JSON=$(dc config --format json) || falha 2 "docker compose config falhou"
lojas "$JSON" || falha 2 "nao achei na receita onde o backend guarda os arquivos"

if [ "$ACAO" = concluir ]; then
  BACKEND=$(dc ps -q backend)
  [ -n "$BACKEND" ] || falha 2 "o backend nao esta rodando; suba antes com: docker compose up -d --wait --wait-timeout 600"
  conferir_aplicada "$JSON" "$BACKEND" ||
    falha 2 "o backend que esta rodando nao usa a configuracao do .env; suba de novo com: docker compose up -d --wait --wait-timeout 600"
  rm -f "$MARCA" "$SEM_BACKEND"
  log "o backend usa a configuracao do .env; marca da troca retirada, o backup volta a rodar"
  exit 0
fi

[ -z "$(dc ps -q backend)" ] ||
  falha 2 "o backend esta rodando; pare antes com: docker compose stop backend (um arquivo enviado durante a copia ficaria de fora)"
BACKEND=$(dc ps -aq backend)
iniciado=""
[ -z "$BACKEND" ] || iniciado=$(docker inspect -f '{{.State.StartedAt}}' "$BACKEND")
if [ -n "$BACKEND" ] && [[ $iniciado != 0001-* ]]; then
  rm -f "$SEM_BACKEND"
  parado=$(docker inspect -f '{{.State.FinishedAt}}' "$BACKEND" | sed 's/ [A-Z][A-Z]*$//')
  parado_s=$(date -u -d "$parado" +%s 2>/dev/null) || falha 2 "nao consegui ler quando o backend parou ($parado)"
  falta=$((parado_s + ESPERA_ASSINADOS - $(date -u +%s)))
  [ "$falta" -le 0 ] ||
    falha 2 "o backend parou ha pouco, e os enderecos assinados que ele entregou ainda valem: um arquivo pode chegar depois da copia. Rode de novo depois de $(date -d "@$((parado_s + ESPERA_ASSINADOS))" +%H:%M) (faltam $(((falta + 59) / 60)) minutos)"
else
  # Sem conteiner que ja rodou, nao ha como saber quando o ultimo backend
  # parou, e remover o conteiner nao cancela os enderecos que ele entregou. A
  # prova de drenagem e esta: a primeira execucao sem backend anota a hora, e a
  # copia so roda 16 minutos depois, se o registro de eventos do docker mostrar
  # que nenhum backend desta pilha subiu nesse meio-tempo.
  [ -s "$SEM_BACKEND" ] || date -u +%s >"$SEM_BACKEND"
  desde=$(cat "$SEM_BACKEND")
  falta=$((desde + ESPERA_ASSINADOS - $(date -u +%s)))
  [ "$falta" -le 0 ] ||
    falha 2 "nao ha conteiner do backend que ja tenha rodado, entao nao da para saber quando o ultimo parou, e os enderecos assinados que ele entregou podem valer ainda. A espera conta desde $(date -d "@$desde" +%H:%M): rode de novo depois de $(date -d "@$((desde + ESPERA_ASSINADOS))" +%H:%M) (faltam $(((falta + 59) / 60)) minutos), sem subir o backend"
  subidas=$(docker events --since "$desde" --until "$(date -u +%s)" --filter type=container --filter event=start     --filter "label=com.docker.compose.project=$(jq -r .name <<<"$JSON")" --filter label=com.docker.compose.service=backend     --format '{{json .}}' </dev/null) || falha 2 "nao consegui ler o registro de eventos do docker, que prova que nenhum backend subiu na espera"
  if [ -n "$subidas" ]; then
    rm -f "$SEM_BACKEND"
    falha 2 "um backend desta pilha subiu depois de $(date -d "@$desde" +%H:%M); a espera dos enderecos assinados recomeca. Pare e remova o backend e rode de novo"
  fi
fi
RUSTFS=$(dc ps -q rustfs)
[ -n "$RUSTFS" ] || falha 2 "o rustfs nao esta rodando; suba com: docker compose up -d --wait rustfs"
[ ${#LOJAS_FORA[@]} -gt 0 ] ||
  falha 2 "ARQUIVOS_S3_ENDPOINT esta vazio no .env: nao ha bucket de fora para copiar (veja arquivos-r2.md)"
remoto_s3 rustfs http://rustfs:9000 us-east-1 \
  "$(jq -r '.services.rustfs.environment.RUSTFS_ACCESS_KEY // ""' <<<"$JSON")" \
  "$(jq -r '.services.rustfs.environment.RUSTFS_SECRET_KEY // ""' <<<"$JSON")"

if [ "$SUBSTITUIR" = 1 ]; then
  colisoes=0
  for loja in "${LOJAS_FORA[@]}"; do
    if [ "$ACAO" = ida ]; then de=rustfs:${LOJA_BUCKET[$loja]} para=$loja:${LOJA_BUCKET[$loja]}; else de=$loja:${LOJA_BUCKET[$loja]} para=rustfs:${LOJA_BUCKET[$loja]}; fi
    lista=$(rclone_docker "$RUSTFS" -- check "$de" "$para" --one-way --download --differ - --quiet 2>/dev/null) || true
    [ -z "$lista" ] || {
      printf '%s: estes objetos de %s vao substituir os de %s:\n%s\n' "$loja" "$de" "$para" "$lista" >&2
      colisoes=1
    }
  done
  [ "$colisoes" = 1 ] || falha 2 "nao ha colisao; rode sem --substituir-colisoes"
  printf 'A versao do destino destes objetos se perde. Para substituir, digite SUBSTITUIR e Enter. Qualquer outra resposta cancela.\n' >&2
  read -r resposta || resposta=""
  [ "$resposta" = SUBSTITUIR ] || falha 2 "cancelado; nada foi trocado"
fi

for loja in "${LOJAS_FORA[@]}"; do
  if [ "$ACAO" = ida ]; then de=rustfs:${LOJA_BUCKET[$loja]} para=$loja:${LOJA_BUCKET[$loja]}; else de=$loja:${LOJA_BUCKET[$loja]} para=rustfs:${LOJA_BUCKET[$loja]}; fi
  log "copiando $loja: $de -> $para"
  if [ "$SUBSTITUIR" = 1 ]; then
    if ! rclone_docker "$RUSTFS" -- copy "$de" "$para" --ignore-times --quiet ||
      ! rclone_docker "$RUSTFS" -- check "$de" "$para" --one-way --download --quiet; then
      falha 7 "a copia de $loja falhou ou nao confere; nada foi apagado, rode de novo"
    fi
    continue
  fi
  codigo=0
  copiar_sem_trocar "$RUSTFS" -- "$de" "$para" || codigo=$?
  case $codigo in
    0) ;;
    3) falha 8 "a copia de $loja parou: ha colisoes (acima). Confira cada objeto; para trocar pelo de $de, rode de novo com --substituir-colisoes" ;;
    *) falha 7 "a copia de $loja falhou ou nao confere; nada foi apagado nem trocado, rode de novo" ;;
  esac
done
log "copia conferida. Siga o passo a passo em arquivos-r2.md"
