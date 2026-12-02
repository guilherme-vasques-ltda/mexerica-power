#!/usr/bin/env bash
# Restaura banco, arquivos e configuracao a partir de um backup do backup.sh.
# Pensado para uma maquina limpa, mas funciona por cima de um servidor
# existente: antes de apagar qualquer coisa, mostra o que vai ser trocado e
# pede que o operador digite APAGAR. Passo a passo no README.md ao lado.
#
# Uso:
#   restaurar.sh --listar
#   restaurar.sh --chave CHAVE_PRIVADA (--ultimo | --remoto NOME | --arquivo CAMINHO)
#
# Codigos de saida: 0 ok, 1 erro inesperado, 2 configuracao ou uso,
# 3 download, 4 decifragem ou integridade, 5 cancelado pelo operador,
# 6 configuracao da pilha, 7 arquivos, 8 banco.
set -Eeuo pipefail
umask 077

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$AQUI/lib.sh"

uso() {
  sed -n 's/^#   //p' "$0" >&2
  exit 2
}

CHAVE="" ORIGEM="" VALOR="" LISTAR=0
while [ $# -gt 0 ]; do
  case $1 in
    --listar) LISTAR=1 ;;
    --chave) CHAVE=${2:-} && shift ;;
    --ultimo) ORIGEM=ultimo ;;
    --remoto) ORIGEM=remoto VALOR=${2:-} && shift ;;
    --arquivo) ORIGEM=arquivo VALOR=${2:-} && shift ;;
    *) uso ;;
  esac
  shift
done

carregar_config
precisa curl tar gzip sha256sum docker

if [ "$LISTAR" = 1 ]; then
  exige DESTINO_ENDPOINT DESTINO_BUCKET DESTINO_CHAVE_ID DESTINO_CHAVE_SECRETA
  listar_backups || falha 3 "nao consegui listar o bucket"
  exit 0
fi

{ [ -n "$CHAVE" ] && [ -n "$ORIGEM" ]; } || uso
[ "$ORIGEM" = ultimo ] || [ -n "$VALOR" ] || uso
[ -r "$CHAVE" ] || falha 2 "nao consigo ler a chave privada $CHAVE"
precisa age
[ -f "$PILHA_DIR/docker-compose.yml" ] || falha 2 "nao achei a pilha em PILHA_DIR=$PILHA_DIR (copie o codigo antes)"

mkdir -p "$TRABALHO_DIR"
PASTA=$TRABALHO_DIR/restauracao
rm -rf "$PASTA"
mkdir -p "$PASTA/conteudo"
trap 'rm -rf "$PASTA"' EXIT

if [ "$ORIGEM" = arquivo ]; then
  [ -r "$VALOR" ] || falha 2 "nao consigo ler $VALOR"
  ARQUIVO=$VALOR
else
  exige DESTINO_ENDPOINT DESTINO_BUCKET DESTINO_CHAVE_ID DESTINO_CHAVE_SECRETA
  if [ "$ORIGEM" = ultimo ]; then
    VALOR=$(listar_backups | tail -n 1) || falha 3 "nao consegui listar o bucket"
    [ -n "$VALOR" ] || falha 3 "nao ha backup no bucket"
  fi
  ARQUIVO=$PASTA/backup.tar.age
  log "baixando $VALOR"
  s3 "$VALOR" -o "$ARQUIVO" || falha 3 "nao consegui baixar $VALOR"
fi

log "decifrando e conferindo"
age -d -i "$CHAVE" "$ARQUIVO" | tar -C "$PASTA/conteudo" -xf - || falha 4 "nao consegui decifrar (chave errada ou arquivo danificado)"
C=$PASTA/conteudo
(cd "$C" && sha256sum --quiet -c SOMAS.sha256) || falha 4 "as somas de verificacao do backup nao conferem"
{ [ -s "$C/banco/mongo.archive.gz" ] && [ -f "$C/arquivos/arquivos.tar.gz" ] && [ -f "$C/configuracao/env" ]; } ||
  falha 4 "o backup esta incompleto"

cat >&2 <<EOF

Backup conferido:
$(sed 's/^/  /' "$C/MANIFESTO.txt")
  colecoes: $(wc -l <"$C/banco/contagem.txt"), arquivos: $(wc -l <"$C/arquivos/arquivos.sha256")

A restauracao vai, nesta maquina:
  - trocar $PILHA_DIR/.env (o atual, se existir, fica como .env.antes-da-restauracao-*)
$([ ! -d "$C/configuracao/tunel" ] || echo "  - trocar a pasta do tunel $TUNEL_DIR (a atual, se existir, fica ao lado com o mesmo sufixo)")
  - parar a pilha e APAGAR todo o conteudo dos volumes do mongo e do rustfs
  - gravar neles o banco e os arquivos do backup

Para continuar, digite APAGAR e Enter. Qualquer outra resposta cancela.
EOF
read -r resposta || resposta=""
[ "$resposta" = APAGAR ] || falha 5 "cancelado; nada foi alterado"

SUFIXO=antes-da-restauracao-$(date -u +%Y%m%dT%H%M%SZ)
[ ! -e "$PILHA_DIR/.env" ] || mv "$PILHA_DIR/.env" "$PILHA_DIR/.env.$SUFIXO"
install -m 600 "$C/configuracao/env" "$PILHA_DIR/.env" || falha 6 "nao consegui gravar $PILHA_DIR/.env"
if [ ! -e "$PILHA_DIR/docker-compose.override.yml" ] && [ -f "$C/configuracao/docker-compose.override.yml" ]; then
  install -m 600 "$C/configuracao/docker-compose.override.yml" "$PILHA_DIR/docker-compose.override.yml"
fi
if [ -d "$C/configuracao/tunel" ]; then
  [ -n "$TUNEL_DIR" ] || falha 6 "o backup tem a credencial do tunel, mas TUNEL_DIR esta vazio"
  [ ! -e "$TUNEL_DIR" ] || mv "$TUNEL_DIR" "$TUNEL_DIR.$SUFIXO"
  mkdir -p "$(dirname "$TUNEL_DIR")"
  { cp -R "$C/configuracao/tunel" "$TUNEL_DIR" && chmod -R go-rwx "$TUNEL_DIR"; } || falha 6 "nao consegui gravar $TUNEL_DIR"
fi
log "configuracao gravada"

dc down >/dev/null 2>&1 || falha 6 "docker compose down falhou"
dc create mongo rustfs >/dev/null 2>&1 || falha 6 "docker compose create falhou"
MONGO=$(dc ps -aq mongo)
RUSTFS=$(dc ps -aq rustfs)
IMAGEM_MONGO=$(docker inspect -f '{{.Config.Image}}' "$MONGO")
VOLUME_RUSTFS=$(volume_em "$RUSTFS" /data)
[ -n "$VOLUME_RUSTFS" ] || falha 7 "nao achei o volume de dados do rustfs"

docker run --rm --network none -v "$VOLUME_RUSTFS:/destino" -v "$C/arquivos:/restauracao:ro" --entrypoint sh "$IMAGEM_MONGO" -c '
  set -e
  find /destino -mindepth 1 -delete
  gzip -dc /restauracao/arquivos.tar.gz | tar -C /destino -xpf -
  cd /destino && sha256sum --quiet -c /restauracao/arquivos.sha256' </dev/null ||
  falha 7 "nao consegui gravar ou conferir os arquivos"
log "arquivos gravados e conferidos: $(wc -l <"$C/arquivos/arquivos.sha256")"

docker run --rm --network none --volumes-from "$MONGO" --entrypoint sh "$IMAGEM_MONGO" \
  -c 'find /data/db /data/configdb -mindepth 1 -delete' </dev/null || falha 8 "nao consegui limpar o volume do banco"
dc up -d --wait --wait-timeout 300 mongo >/dev/null 2>&1 || falha 8 "o mongo nao ficou saudavel"
oplog=()
[ "$(sed -n 's/^oplog: //p' "$C/MANIFESTO.txt")" != sim ] || oplog=(--oplogReplay)
(cd "$PILHA_DIR" && docker compose exec -T mongo mongorestore --quiet --archive --gzip --drop "${oplog[@]}") \
  <"$C/banco/mongo.archive.gz" || falha 8 "o mongorestore falhou"
contar_documentos >"$PASTA/contagem-restaurada.txt" || falha 8 "nao consegui contar os documentos restaurados"
if diff -u "$C/banco/contagem.txt" "$PASTA/contagem-restaurada.txt" >&2; then
  log "banco restaurado: a contagem de documentos de cada colecao confere com a do backup"
elif [ ${#oplog[@]} -eq 0 ]; then
  falha 8 "a contagem de documentos restaurada (acima) nao confere com a do backup"
else
  log "AVISO: a contagem acima difere da tirada no inicio do backup. Com oplog, documentos gravados durante o backup explicam uma pequena diferenca."
fi

dc up -d --wait --wait-timeout 300 rustfs >/dev/null 2>&1 || falha 7 "o rustfs nao ficou saudavel"
log "restauracao concluida. Suba o resto com: cd $PILHA_DIR && docker compose up -d --build --wait --wait-timeout 600"
