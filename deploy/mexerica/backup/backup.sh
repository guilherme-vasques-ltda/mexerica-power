#!/usr/bin/env bash
# Backup cifrado do servidor: banco (mongodump), arquivos do RustFS, o .env da
# pilha e a credencial do tunel. Tudo vira um unico arquivo cifrado com a chave
# publica do age, que vai para um bucket S3 compativel. Depois aplica a
# retencao (guarda os MANTER mais novos). Passo a passo no README.md ao lado.
#
# Codigos de saida: 0 ok, 1 erro inesperado, 2 configuracao, 3 banco,
# 4 arquivos, 5 configuracao da pilha, 6 cifragem, 7 envio, 8 retencao.
set -Eeuo pipefail
umask 077

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$AQUI/lib.sh"

ETAPA=configuracao
PASTA=""
SAIDA=""
PAUSADO=0

avisar() {
  local url=$1 texto=$2
  [ -n "$url" ] || return 0
  curl --silent --show-error --max-time 20 --retry 3 --data-raw "$texto" "$url" >/dev/null ||
    log "aviso: nao consegui chamar o endereco de aviso"
}

encerrar() {
  local codigo=$?
  trap - EXIT
  if [ "$PAUSADO" = 1 ]; then
    dc unpause rustfs >/dev/null 2>&1 || log "ERRO: nao consegui despausar o rustfs; rode: docker compose unpause rustfs"
  fi
  [ -z "$PASTA" ] || rm -rf "$PASTA"
  [ -z "$SAIDA" ] || rm -f "$SAIDA"
  if [ "$codigo" = 0 ]; then
    avisar "${AVISO_URL_SUCESSO:-}" "backup ok: ${NOME:-}"
  else
    log "backup FALHOU na etapa '$ETAPA' (codigo $codigo)"
    avisar "${AVISO_URL_FALHA:-}" "backup falhou na etapa $ETAPA (codigo $codigo)"
  fi
  exit "$codigo"
}
trap encerrar EXIT

carregar_config
exige DESTINO_ENDPOINT DESTINO_BUCKET DESTINO_CHAVE_ID DESTINO_CHAVE_SECRETA CHAVE_PUBLICA
precisa age curl tar gzip sha256sum flock docker
case $MANTER in '' | *[!0-9]* | 0) falha 2 "MANTER precisa ser um numero maior que zero" ;; esac
[ -f "$PILHA_DIR/docker-compose.yml" ] || falha 2 "nao achei a pilha em PILHA_DIR=$PILHA_DIR"

destinatarios=()
for chave in $CHAVE_PUBLICA; do
  case $chave in age1*) destinatarios+=(-r "$chave") ;; *) falha 2 "CHAVE_PUBLICA deve ter chaves publicas do age (comecam com age1)" ;; esac
done

mkdir -p "$TRABALHO_DIR"
exec 9>"$TRABALHO_DIR/.trava"
flock -n 9 || falha 2 "outro backup ja esta rodando"

NOME=backup-$(date -u +%Y%m%dT%H%M%SZ).tar.age
OBJETO=$DESTINO_PREFIXO$NOME
PASTA=$TRABALHO_DIR/montagem
SAIDA=$TRABALHO_DIR/$NOME
rm -rf "$PASTA"
mkdir -p "$PASTA/banco" "$PASTA/arquivos" "$PASTA/configuracao"
log "inicio do backup $OBJETO"

ETAPA=banco
MONGO=$(dc ps -q mongo) || falha 3 "docker compose ps falhou"
[ -n "$MONGO" ] || falha 3 "o conteiner mongo nao esta rodando"
IMAGEM_MONGO=$(docker inspect -f '{{.Config.Image}}' "$MONGO")
oplog=()
if [ "$(dc exec -T mongo mongosh --quiet --eval 'print(db.hello().setName || "")')" != "" ]; then
  oplog=(--oplog)
fi
contar_documentos >"$PASTA/banco/contagem.txt" || falha 3 "nao consegui contar os documentos"
dc exec -T mongo mongodump --quiet --archive --gzip "${oplog[@]}" >"$PASTA/banco/mongo.archive.gz" ||
  falha 3 "o mongodump falhou"
[ -s "$PASTA/banco/mongo.archive.gz" ] || falha 3 "o mongodump nao gerou nada"
log "banco: $(wc -l <"$PASTA/banco/contagem.txt") colecoes, $(du -h "$PASTA/banco/mongo.archive.gz" | cut -f1) ${oplog[*]:+com oplog}"

ETAPA=arquivos
RUSTFS=$(dc ps -q rustfs) || falha 4 "docker compose ps falhou"
[ -n "$RUSTFS" ] || falha 4 "o conteiner rustfs nao esta rodando"
IMAGEM_RUSTFS=$(docker inspect -f '{{.Config.Image}}' "$RUSTFS")
VOLUME_RUSTFS=$(volume_em "$RUSTFS" /data)
[ -n "$VOLUME_RUSTFS" ] || falha 4 "nao achei o volume de dados do rustfs"
if [ "$PAUSADO" = 0 ] && [ "$PAUSAR_ARQUIVOS" = 1 ]; then
  dc pause rustfs >/dev/null || falha 4 "nao consegui pausar o rustfs (use PAUSAR_ARQUIVOS=0 se o sistema nao permite pausa)"
  PAUSADO=1
fi
docker run --rm --network none -v "$VOLUME_RUSTFS:/origem:ro" --entrypoint sh "$IMAGEM_MONGO" \
  -c 'cd /origem && find . -type f -print0 | sort -z | xargs -0r sha256sum' \
  >"$PASTA/arquivos/arquivos.sha256" </dev/null || falha 4 "nao consegui somar os arquivos"
docker run --rm --network none -v "$VOLUME_RUSTFS:/origem:ro" --entrypoint tar "$IMAGEM_MONGO" \
  -C /origem -cf - . </dev/null | gzip -1 >"$PASTA/arquivos/arquivos.tar.gz" || falha 4 "nao consegui copiar os arquivos"
if [ "$PAUSADO" = 1 ]; then
  dc unpause rustfs >/dev/null || falha 4 "nao consegui despausar o rustfs"
  PAUSADO=0
fi
log "arquivos: $(wc -l <"$PASTA/arquivos/arquivos.sha256") arquivos, $(du -h "$PASTA/arquivos/arquivos.tar.gz" | cut -f1)"

ETAPA=configuracao-da-pilha
[ -f "$PILHA_DIR/.env" ] || falha 5 "nao achei $PILHA_DIR/.env"
cp "$PILHA_DIR/.env" "$PASTA/configuracao/env"
[ ! -f "$PILHA_DIR/docker-compose.override.yml" ] ||
  cp "$PILHA_DIR/docker-compose.override.yml" "$PASTA/configuracao/docker-compose.override.yml"
if [ -n "$TUNEL_DIR" ]; then
  [ -d "$TUNEL_DIR" ] || falha 5 "nao achei a pasta do tunel TUNEL_DIR=$TUNEL_DIR (deixe TUNEL_DIR= vazio se nao usa tunel)"
  cp -R "$TUNEL_DIR" "$PASTA/configuracao/tunel"
fi
{
  echo "formato: 1"
  echo "criado_em: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "imagem_mongo: $IMAGEM_MONGO"
  echo "imagem_rustfs: $IMAGEM_RUSTFS"
  echo "oplog: ${oplog[*]:+sim}"
  echo "tunel: ${TUNEL_DIR:+sim}"
} >"$PASTA/MANIFESTO.txt"
(cd "$PASTA" && find . -type f -print0 | sort -z | xargs -0 sha256sum) >"$TRABALHO_DIR/SOMAS.sha256"
mv "$TRABALHO_DIR/SOMAS.sha256" "$PASTA/SOMAS.sha256"

ETAPA=cifragem
tar -C "$PASTA" -cf - . | age "${destinatarios[@]}" -o "$SAIDA" || falha 6 "a cifragem falhou"
rm -rf "$PASTA"
PASTA=""
TAMANHO=$(stat -c %s "$SAIDA")
# Um envio unico (PUT) aceita ate 5 GiB no S3 e no R2.
[ "$TAMANHO" -lt 5368709120 ] || falha 6 "o backup tem $TAMANHO bytes, acima do limite de 5 GiB de um envio unico"
log "cifrado: $NOME, $TAMANHO bytes"

ETAPA=envio
s3 "$OBJETO" --upload-file "$SAIDA" -o /dev/null || falha 7 "o envio ao bucket falhou"
remoto=$(s3 "$OBJETO" --head | tr -d '\r' | awk -F': ' 'tolower($1) == "content-length" { print $2 }') ||
  falha 7 "nao consegui conferir o objeto enviado"
[ "$remoto" = "$TAMANHO" ] || falha 7 "o bucket tem $remoto bytes e o arquivo local tem $TAMANHO"
log "enviado e conferido: $OBJETO"

ETAPA=retencao
lista=$(listar_backups) || falha 8 "nao consegui listar o bucket"
printf '%s\n' "$lista" | grep -qxF "$OBJETO" || falha 8 "o backup novo nao aparece na lista do bucket; nada foi apagado"
apagar=$(printf '%s\n' "$lista" | head -n "-$MANTER")
! printf '%s\n' "$apagar" | grep -qxF "$OBJETO" ||
  falha 8 "o bucket tem $MANTER backups com data posterior a do novo (relogio atrasado?); nada foi apagado"
for antigo in $apagar; do
  s3 "$antigo" -X DELETE -o /dev/null || falha 8 "nao consegui apagar $antigo"
  log "retencao: apagado $antigo"
done
log "fim: $(printf '%s\n' "$lista" | wc -l) backups no bucket antes da retencao, mantidos os $MANTER mais novos"
