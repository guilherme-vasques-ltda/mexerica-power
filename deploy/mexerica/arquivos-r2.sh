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
#   arquivos-r2.sh --concluir    confere o backend que subiu contra o destino da ultima copia e tira a marca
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
# O docker compose da preferencia as variaveis exportadas no shell sobre o
# .env: com elas, o --concluir da volta compararia um backend ainda no R2 com
# uma receita tambem no R2. Para em vez de limpar em silencio.
herdadas=$(compgen -e | grep '^ARQUIVOS_S3_' | tr '\n' ' ') || true
[ -z "$herdadas" ] ||
  falha 2 "este shell exporta $herdadas; o docker compose usaria esses valores no lugar do .env. Rode num shell sem elas (unset $herdadas); nada foi alterado"
carregar_config
precisa docker jq flock
preparar_pastas
travar || falha 2 "um backup ou uma restauracao esta rodando; espere terminar e rode de novo. Nada foi alterado"
[ -f "$PILHA_DIR/docker-compose.yml" ] || falha 2 "nao achei a pilha em PILHA_DIR=$PILHA_DIR"
MARCA=$PILHA_DIR/$MARCA_TROCA

if [ "$ACAO" = comecar ]; then
  printf 'troca de armazenamento comecada em %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$MARCA"
  log "troca marcada em $MARCA; o backup nao roda ate o --concluir"
  exit 0
fi
[ -f "$MARCA" ] || falha 2 "a troca nao foi marcada; rode antes: $0 --comecar (veja arquivos-r2.md)"
JSON=$(dc config --format json) || falha 2 "docker compose config falhou"
lojas "$JSON" || falha 2 "nao achei na receita onde o backend guarda os arquivos"

if [ "$ACAO" = concluir ]; then
  # A direcao vem da ultima copia conferida depois do ultimo --comecar: a ida
  # so conclui com os dois armazenamentos fora (na origem aprovada, conferida
  # acima), e a volta so com os dois no RustFS da pilha.
  sentido=$(awk '/^troca de armazenamento comecada/ { s = "" } /^copia (ida|volta) conferida/ { s = $2 } END { print s }' "$MARCA")
  case $sentido in
    ida) [ ${#LOJAS_FORA[@]} = 2 ] ||
      falha 2 "a ultima copia foi para fora, mas a receita guarda fora so: ${LOJAS_FORA[*]:-nada}. Confira as linhas ARQUIVOS_S3_ do .env e suba de novo; a marca continua" ;;
    volta) [ ${#LOJAS_FORA[@]} = 0 ] ||
      falha 2 "a ultima copia foi a volta ao RustFS, mas a receita ainda guarda fora: ${LOJAS_FORA[*]}. Tire as linhas ARQUIVOS_S3_ do .env e suba de novo; a marca continua" ;;
    *) falha 2 "nenhuma copia conferida desde o --comecar; rode a copia antes do --concluir (veja arquivos-r2.md)" ;;
  esac
  destinos=$(awk '/^troca de armazenamento comecada|^copia (ida|volta) conferida/ { d = "" } /^destino / { d = d $0 "\n" } END { printf "%s", d }' "$MARCA")
  for loja in transferencias skills; do
    anotado=$(grep "^destino $loja " <<<"$destinos") || true
    [ -n "$anotado" ] ||
      falha 2 "a ultima copia conferida nao anotou o destino de $loja; rode a copia de novo antes do --concluir; a marca continua"
    printf -v aplicado 'destino %s %q %q' "$loja" "${LOJA_ENDPOINT[$loja]}" "${LOJA_BUCKET[$loja]}"
    [ "$anotado" = "$aplicado" ] ||
      falha 2 "$loja: o endereco ou o bucket da receita difere do destino da copia; confira a receita e a marca antes de concluir. A marca continua"
  done
  BACKEND=$(dc ps -q backend)
  [ -n "$BACKEND" ] || falha 2 "o backend nao esta rodando; suba antes com: docker compose up -d --wait --wait-timeout 600"
  conferir_aplicada "$JSON" "$BACKEND" ||
    falha 2 "o backend que esta rodando nao usa a configuracao do .env; suba de novo com: docker compose up -d --wait --wait-timeout 600"
  rm -f "$MARCA"
  log "o backend usa a configuracao do .env; marca da troca retirada, o backup volta a rodar"
  exit 0
fi

[ -z "$(dc ps -q backend)" ] ||
  falha 2 "o backend esta rodando; pare antes com: docker compose stop backend (um arquivo enviado durante a copia ficaria de fora)"
BACKEND=$(dc ps -aq backend)
iniciado=""
[ -z "$BACKEND" ] || iniciado=$(docker inspect -f '{{.State.StartedAt}}' "$BACKEND")
if [ -n "$BACKEND" ] && [[ $iniciado != 0001-* ]]; then
  parado=$(docker inspect -f '{{.State.FinishedAt}}' "$BACKEND" | sed 's/ [A-Z][A-Z]*$//')
  parado_s=$(date -u -d "$parado" +%s 2>/dev/null) || falha 2 "nao consegui ler quando o backend parou ($parado)"
  falta=$((parado_s + ESPERA_ASSINADOS - $(date -u +%s)))
  [ "$falta" -le 0 ] ||
    falha 2 "o backend parou ha pouco, e os enderecos assinados que ele entregou ainda valem: um arquivo pode chegar depois da copia. Rode de novo depois de $(date -d "@$((parado_s + ESPERA_ASSINADOS))" +%H:%M) (faltam $(((falta + 59) / 60)) minutos)"
else
  # Sem conteiner que ja rodou, nao ha como saber quando o ultimo backend
  # parou, e o registro de eventos do docker e curto demais para provar que
  # nenhum subiu depois. Recusa em vez de adivinhar.
  falha 2 "nao ha conteiner do backend que ja tenha rodado, entao nao da para provar quando o ultimo parou, e os enderecos assinados que ele entregou podem valer ainda. Mantenha o backend parado e veja a recuperacao em arquivos-r2.md. Nada foi copiado"
fi
RUSTFS=$(dc ps -q rustfs)
[ -n "$RUSTFS" ] || falha 2 "o rustfs nao esta rodando; suba com: docker compose up -d --wait rustfs"
[ ${#LOJAS_FORA[@]} -gt 0 ] ||
  falha 2 "ARQUIVOS_S3_ENDPOINT esta vazio no .env: nao ha bucket de fora para copiar (veja arquivos-r2.md)"
remoto_s3 rustfs http://rustfs:9000 us-east-1 \
  "$(jq -r '.services.rustfs.environment.RUSTFS_ACCESS_KEY // ""' <<<"$JSON")" \
  "$(jq -r '.services.rustfs.environment.RUSTFS_SECRET_KEY // ""' <<<"$JSON")"

# Os nomes do lado do RustFS sao os da receita de origem; o destino de fora pode
# ter outro nome (mexerica-*), porque os registros gravam o nome do bucket.
declare -A BALDE_RUSTFS=( [transferencias]=nuphos-file-transfers [skills]=nuphos-skills )

if [ "$SUBSTITUIR" = 1 ]; then
  colisoes=0
  for loja in "${LOJAS_FORA[@]}"; do
    if [ "$ACAO" = ida ]; then de=rustfs:${BALDE_RUSTFS[$loja]} para=$loja:${LOJA_BUCKET[$loja]}; else de=$loja:${LOJA_BUCKET[$loja]} para=rustfs:${BALDE_RUSTFS[$loja]}; fi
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
  if [ "$ACAO" = ida ]; then de=rustfs:${BALDE_RUSTFS[$loja]} para=$loja:${LOJA_BUCKET[$loja]}; else de=$loja:${LOJA_BUCKET[$loja]} para=rustfs:${BALDE_RUSTFS[$loja]}; fi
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
{
  printf 'copia %s conferida em %s\n' "$ACAO" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  for loja in "${LOJAS_FORA[@]}"; do
    destino=http://rustfs:9000
    [ "$ACAO" = volta ] || destino=${LOJA_ENDPOINT[$loja]}
    printf 'destino %s %q %q\n' "$loja" "$destino" "${LOJA_BUCKET[$loja]}"
  done
} >>"$MARCA"
log "copia conferida. Siga o passo a passo em arquivos-r2.md"
