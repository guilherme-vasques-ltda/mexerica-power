#!/usr/bin/env bash
# Backup cifrado do servidor: banco (mongodump), arquivos do RustFS, dos bots e
# dos Documentos do Cofre, o .env da pilha e a credencial do tunel. Tudo vira um unico arquivo cifrado com a chave
# publica do age, que vai para um bucket S3 compativel. Depois aplica a
# retencao (guarda os MANTER mais novos). Passo a passo no README.md ao lado.
#
# Uso:
#   backup.sh                    faz o backup
#   backup.sh --offline          faz o backup sem conteiner do backend (veja o README)
#   backup.sh --confirmar-chave  confirma a chave publica atual (depois de um ensaio de restauracao)
#   backup.sh --limpar           so desfaz o que uma execucao morta deixou (o systemd chama ao fim)
#
# Codigos de saida: 0 ok, 1 erro inesperado, 2 configuracao, 3 banco,
# 4 arquivos, 5 configuracao da pilha, 6 cifragem, 7 envio, 8 retencao,
# 9 chave publica sem confirmacao (backup enviado, nada antigo apagado).
set -Eeuo pipefail
umask 077

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$AQUI/lib.sh"

MODO=backup
OFFLINE=0
case ${1:-} in
  '') ;;
  --offline) OFFLINE=1 ;;
  --confirmar-chave) MODO=confirmar ;;
  --limpar) MODO=limpar ;;
  *)
    sed -n 's/^#   //p' "$0" >&2
    exit 2
    ;;
esac

if [ "$MODO" = limpar ]; then
  carregar_config
  precisa docker flock
  preparar_pastas
  if ! travar; then
    log "limpeza: outra execucao esta rodando; ela cuida da propria pasta"
    exit 0
  fi
  reconciliar || falha 1 "a limpeza falhou"
  exit 0
fi

if [ "$MODO" = confirmar ]; then
  carregar_config
  exige CHAVE_PUBLICA
  precisa flock sha256sum
  preparar_pastas
  travar || falha 2 "outra execucao (backup ou restauracao) esta rodando; tente de novo depois"
  anterior=$(cat "$ESTADO_DIR/chave-confirmada" 2>/dev/null || true)
  chave_id >"$ESTADO_DIR/chave-confirmada"
  log "chave publica confirmada: $(cat "$ESTADO_DIR/chave-confirmada")${anterior:+ (antes: $anterior)}. A retencao volta a apagar os backups antigos."
  exit 0
fi

ETAPA=configuracao
PASTA=""
SAIDA=""
PAUSADO=0

# avisar URL TEXTO: o endereco leva a credencial do servico de aviso, entao vai
# ao curl pela entrada padrao (nunca na linha de comando) e nao vai ao registro.
avisar() {
  local url=$1 texto=$2 codigo=0
  [[ $url == https://* ]] || return 0
  url=${url//\\/\\\\}
  url=${url//\"/\\\"}
  printf 'url = "%s"\n' "$url" |
    curl --config - --silent --fail --max-time 20 --retry 3 --data-raw "$texto" -o /dev/null 2>/dev/null ||
    codigo=$?
  [ "$codigo" = 0 ] || log "aviso: nao consegui chamar o endereco de aviso (codigo $codigo do curl)"
}

encerrar() {
  local codigo=$?
  trap - EXIT
  if [ "$PAUSADO" = 1 ]; then
    if docker unpause "$RUSTFS" >/dev/null 2>&1; then
      rm -f "$ESTADO_DIR/pausado"
    else
      log "ERRO: nao consegui despausar o rustfs; a proxima execucao tenta de novo, ou rode: docker unpause $RUSTFS"
    fi
  fi
  [ -z "$PASTA" ] || rm -rf "$PASTA"
  [ -z "$SAIDA" ] || rm -f "$SAIDA"
  if [ "$codigo" = 0 ]; then
    avisar "${AVISO_URL_SUCESSO:-}" "backup ok: ${NOME:-} sha256 ${SOMA:-}"
  else
    log "backup FALHOU na etapa '$ETAPA' (codigo $codigo)"
    avisar "${AVISO_URL_FALHA:-}" "backup falhou na etapa $ETAPA (codigo $codigo)"
  fi
  exit "$codigo"
}
trap encerrar EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP

carregar_config
exige DESTINO_ENDPOINT DESTINO_BUCKET DESTINO_CHAVE_ID DESTINO_CHAVE_SECRETA CHAVE_PUBLICA
precisa age curl tar gzip sha256sum flock docker jq
case $MANTER in '' | *[!0-9]*) falha 2 "MANTER precisa ser um numero (0 = quem apaga e o ciclo de vida do bucket)" ;; esac
[ -f "$PILHA_DIR/docker-compose.yml" ] || falha 2 "nao achei a pilha em PILHA_DIR=$PILHA_DIR"

destinatarios=()
for chave in $CHAVE_PUBLICA; do
  case $chave in age1*) destinatarios+=(-r "$chave") ;; *) falha 2 "CHAVE_PUBLICA deve ter chaves publicas do age (comecam com age1)" ;; esac
done
CHAVE_ID=$(chave_id)

preparar_pastas
travar || falha 2 "outra execucao (backup ou restauracao) ja esta rodando"
[ ! -e "$ESTADO_DIR/restauracao-incompleta" ] ||
  falha 2 "ha uma restauracao incompleta nesta maquina ($(tr '\n' ' ' <"$ESTADO_DIR/restauracao-incompleta")); termine a restauracao antes de voltar a fazer backup"
reconciliar || falha 2 "nao consegui desfazer o que uma execucao anterior deixou (veja as linhas acima)"
[ ! -e "$PILHA_DIR/$MARCA_TROCA" ] ||
  falha 2 "ha uma troca de armazenamento dos arquivos em andamento ($PILHA_DIR/$MARCA_TROCA); o backup volta a rodar depois de: arquivos-r2.sh --concluir"
NOME=backup-$(date -u +%Y%m%dT%H%M%SZ).tar.age
OBJETO=$DESTINO_PREFIXO$NOME
PASTA=$TRABALHO_DIR/montagem
SAIDA=$TRABALHO_DIR/$NOME
mkdir -p "$PASTA/banco" "$PASTA/arquivos" "$PASTA/configuracao"
log "inicio do backup $OBJETO"

# Uma configuracao so: o .env, o override e o tunel sao copiados agora para o
# pacote, e a receita sai dessa copia num ambiente limpo, sem as variaveis do
# shell, como a restauracao a renderiza. O backend em uso precisa ter sido
# criado com ela, no comeco e de novo antes de cifrar. Sem conteiner do
# backend nao ha prova, e o backup so roda com --offline.
ETAPA=configuracao-da-pilha
[ -f "$PILHA_DIR/.env" ] || falha 5 "nao achei $PILHA_DIR/.env"
cp "$PILHA_DIR/.env" "$PASTA/configuracao/env"
receita=(-f "$PILHA_DIR/docker-compose.yml")
if [ -f "$PILHA_DIR/docker-compose.override.yml" ]; then
  cp "$PILHA_DIR/docker-compose.override.yml" "$PASTA/configuracao/docker-compose.override.yml"
  receita+=(-f "$PASTA/configuracao/docker-compose.override.yml")
fi
if [ -n "$TUNEL_DIR" ]; then
  [ -d "$TUNEL_DIR" ] || falha 5 "nao achei a pasta do tunel TUNEL_DIR=$TUNEL_DIR (deixe TUNEL_DIR= vazio se nao usa tunel)"
  [ -z "$(find "$TUNEL_DIR" ! -type f ! -type d)" ] || falha 5 "a pasta do tunel tem link ou arquivo especial; a restauracao recusaria o backup"
  cp -R "$TUNEL_DIR" "$PASTA/configuracao/tunel"
fi
JSON_PILHA=$(env -i PATH="$PATH" HOME="$HOME" ${XDG_RUNTIME_DIR:+XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR"} \
  ${DOCKER_HOST:+DOCKER_HOST="$DOCKER_HOST"} ${DOCKER_CONTEXT:+DOCKER_CONTEXT="$DOCKER_CONTEXT"} \
  ${DOCKER_CONFIG:+DOCKER_CONFIG="$DOCKER_CONFIG"} docker compose --project-directory "$PILHA_DIR" \
  "${receita[@]}" --env-file "$PASTA/configuracao/env" config --format json </dev/null) ||
  falha 5 "docker compose config falhou com a configuracao copiada"
lojas "$JSON_PILHA" || falha 5 "nao achei na receita onde o backend guarda os arquivos"
BACKEND=$(dc ps -aq backend) || falha 5 "docker compose ps falhou"
if [ -n "$BACKEND" ]; then
  conferir_aplicada "$JSON_PILHA" "$BACKEND" ||
    falha 5 "a configuracao que iria no backup nao e a que o backend usa (uma variavel exportada no shell nao conta); suba de novo com: docker compose up -d --wait --wait-timeout 600 (ou termine a troca em andamento)"
elif [ "$OFFLINE" = 1 ]; then
  log "modo offline: sem conteiner do backend para comparar; a origem dos arquivos foi conferida contra a lista de origens aprovadas"
else
  falha 5 "nao ha conteiner do backend para provar que a configuracao do backup e a que ele usa; suba a pilha, ou, com ela parada de proposito, rode: backup.sh --offline"
fi

# O banco vem antes dos arquivos: tudo o que o banco cita ja existe quando os
# arquivos sao copiados (veja "Escolhas e limites" no README).
ETAPA=banco
MONGO=$(dc ps -q mongo) || falha 3 "docker compose ps falhou"
[ -n "$MONGO" ] || falha 3 "o conteiner mongo nao esta rodando"
IMAGEM_MONGO=$(docker inspect -f '{{.Config.Image}}' "$MONGO")
oplog=()
if [ "$(dc exec -T mongo mongosh --quiet --eval 'print(db.hello().setName || "")')" != "" ]; then
  oplog=(--oplog)
fi
contar_documentos dc exec -T mongo >"$PASTA/banco/contagem.txt" || falha 3 "nao consegui contar os documentos"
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
if [ "$PAUSAR_ARQUIVOS" = 1 ]; then
  # O registro diz "intencao" antes do docker pause e "confirmada" depois que
  # ele voltou com sucesso. So a pausa desta execucao e desfeita: se o pause
  # falhar (outro processo pausou antes), nada e despausado.
  [ "$(docker inspect -f '{{.State.Paused}}' "$RUSTFS")" = false ] ||
    falha 4 "o rustfs ja estava pausado por outra pessoa ou processo; despause e rode de novo"
  { printf '%s intencao\n' "$RUSTFS" >"$ESTADO_DIR/pausado.tmp" &&
    mv -f "$ESTADO_DIR/pausado.tmp" "$ESTADO_DIR/pausado"; } || falha 4 "nao consegui gravar o registro da pausa"
  if ! docker pause "$RUSTFS" >/dev/null; then
    rm -f "$ESTADO_DIR/pausado"
    falha 4 "nao consegui pausar o rustfs (outro processo o pausou, ou o sistema nao permite pausa: use PAUSAR_ARQUIVOS=0); nada foi despausado"
  fi
  PAUSADO=1
  { printf '%s confirmada\n' "$RUSTFS" >"$ESTADO_DIR/pausado.tmp" &&
    mv -f "$ESTADO_DIR/pausado.tmp" "$ESTADO_DIR/pausado"; } || falha 4 "nao consegui confirmar o registro da pausa"
fi
docker run --rm "${SEM_REGISTRO[@]}" --network none -v "$VOLUME_RUSTFS:/origem:ro" --entrypoint sh "$IMAGEM_MONGO" \
  -c 'cd /origem && find . -type f -print0 | sort -z | xargs -0r sha256sum' \
  >"$PASTA/arquivos/arquivos.sha256" </dev/null || falha 4 "nao consegui somar os arquivos"
docker run --rm "${SEM_REGISTRO[@]}" --network none -v "$VOLUME_RUSTFS:/origem:ro" --entrypoint tar "$IMAGEM_MONGO" \
  -C /origem -cf - . </dev/null | gzip -1 >"$PASTA/arquivos/arquivos.tar.gz" || falha 4 "nao consegui copiar os arquivos"
if [ "$PAUSADO" = 1 ]; then
  docker unpause "$RUSTFS" >/dev/null || falha 4 "nao consegui despausar o rustfs"
  rm -f "$ESTADO_DIR/pausado"
  PAUSADO=0
fi
log "arquivos: $(wc -l <"$PASTA/arquivos/arquivos.sha256") arquivos, $(du -h "$PASTA/arquivos/arquivos.tar.gz" | cut -f1)"

# Arquivos dos bots (MEXERICA_BOT_STORAGE): volume proprio do backend, fora do
# RustFS. Copiado sem pausar o backend; veja copiar_bots no lib.sh.
ETAPA=arquivos-dos-bots
BOTS=$(volume_bots "$JSON_PILHA") || falha 4 "nao consegui ler na receita a pasta dos arquivos dos bots"
[ "$BOTS" != "?" ] || falha 4 "a pasta dos arquivos dos bots (MEXERICA_BOT_STORAGE_DIR) do backend nao e um volume nomeado; o backup so sabe copiar volume"
VOLUME_BOTS=${BOTS%%$'\t'*}
if [ -n "$VOLUME_BOTS" ]; then
  docker volume inspect "$VOLUME_BOTS" >/dev/null 2>&1 </dev/null || falha 4 "nao achei o volume $VOLUME_BOTS dos arquivos dos bots"
  mkdir -p "$PASTA/arquivos-bots"
  copiar_bots "$VOLUME_BOTS" "$IMAGEM_MONGO" "$PASTA/arquivos-bots" || falha 4 "nao consegui copiar os arquivos dos bots ($VOLUME_BOTS)"
  log "arquivos dos bots: $(wc -l <"$PASTA/arquivos-bots/arquivos.sha256") arquivos, $(du -h "$PASTA/arquivos-bots/arquivos.tar.gz" | cut -f1)"
fi

# Arquivos dos Documentos do Cofre (MEXERICA_VAULT_FILES_DIR): volume proprio do
# backend, gravado como o dos bots. Os bytes ja chegam cifrados do aparelho de
# cada pessoa; o backup os cifra de novo com o resto. Copiado sem pausar o backend.
ETAPA=arquivos-do-cofre
COFRE=$(volume_cofre "$JSON_PILHA") || falha 4 "nao consegui ler na receita a pasta dos arquivos do Cofre"
[ "$COFRE" != "?" ] || falha 4 "a pasta dos arquivos do Cofre (MEXERICA_VAULT_FILES_DIR) do backend nao e um volume nomeado; o backup so sabe copiar volume"
VOLUME_COFRE=${COFRE%%$'\t'*}
if [ -n "$VOLUME_COFRE" ]; then
  docker volume inspect "$VOLUME_COFRE" >/dev/null 2>&1 </dev/null || falha 4 "nao achei o volume $VOLUME_COFRE dos arquivos do Cofre"
  mkdir -p "$PASTA/arquivos-cofre"
  copiar_volume "$VOLUME_COFRE" "$IMAGEM_MONGO" "$PASTA/arquivos-cofre" "a copia dos arquivos do Cofre ($VOLUME_COFRE)" ||
    falha 4 "nao consegui copiar os arquivos do Cofre ($VOLUME_COFRE)"
  log "arquivos do Cofre: $(wc -l <"$PASTA/arquivos-cofre/arquivos.sha256") arquivos, $(du -h "$PASTA/arquivos-cofre/arquivos.tar.gz" | cut -f1)"
fi

# Arquivos de transferencia e skills guardados fora da pilha (no R2): baixa
# uma copia de cada bucket. O R2 nao guarda versoes, entao esta copia e a unica
# volta para um arquivo apagado ou trocado la.
ETAPA=arquivos-fora
for loja in "${LOJAS_FORA[@]}"; do
  mkdir -p "$PASTA/arquivos-fora/$loja"
  rclone_docker "$RUSTFS" -v "$PASTA/arquivos-fora/$loja:/copia" -- \
    copy "$loja:${LOJA_BUCKET[$loja]}" /copia --quiet ||
    falha 4 "nao consegui baixar o bucket ${LOJA_BUCKET[$loja]} ($loja)"
  log "arquivos fora da pilha ($loja): $(find "$PASTA/arquivos-fora/$loja" -type f | wc -l) arquivos, $(du -sh "$PASTA/arquivos-fora/$loja" | cut -f1)"
done

ETAPA=configuracao-da-pilha
agora=$(dc ps -aq backend) || falha 5 "docker compose ps falhou"
[ "$agora" = "$BACKEND" ] ||
  falha 5 "o conteiner do backend mudou durante o backup; a configuracao copiada pode nao ser a que ele usa. Rode o backup de novo"
[ -z "$BACKEND" ] || conferir_aplicada "$JSON_PILHA" "$BACKEND" ||
  falha 5 "o backend deixou de combinar com a configuracao copiada durante o backup; rode de novo"
{
  echo "formato: 1"
  echo "criado_em: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "imagem_mongo: $IMAGEM_MONGO"
  echo "imagem_rustfs: $IMAGEM_RUSTFS"
  echo "oplog: ${oplog[*]:+sim}"
  echo "tunel: ${TUNEL_DIR:+sim}"
  echo "arquivos_fora: ${LOJAS_FORA[*]}"
  echo "arquivos_bots: ${VOLUME_BOTS:+sim}"
  echo "arquivos_cofre: ${VOLUME_COFRE:+sim}"
  echo "chave_publica_id: $CHAVE_ID"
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
SOMA=$(sha256sum "$SAIDA" | cut -d' ' -f1)
log "cifrado: $NOME, $TAMANHO bytes, sha256 $SOMA, chave publica $CHAVE_ID"

ETAPA=envio
s3 "$OBJETO" --upload-file "$SAIDA" -o /dev/null || falha 7 "o envio ao bucket falhou"
remoto=$(s3 "$OBJETO" --head | tr -d '\r' | awk -F': ' 'tolower($1) == "content-length" { print $2 }') ||
  falha 7 "nao consegui conferir o objeto enviado"
[ "$remoto" = "$TAMANHO" ] || falha 7 "o bucket tem $remoto bytes e o arquivo local tem $TAMANHO"
log "enviado e conferido: $OBJETO"

ETAPA=retencao
confirmada=$(cat "$ESTADO_DIR/chave-confirmada" 2>/dev/null || true)
[ "$confirmada" = "$CHAVE_ID" ] ||
  falha 9 "o backup foi enviado, mas a chave publica $CHAVE_ID ainda nao foi confirmada${confirmada:+ (a confirmada era $confirmada)}. Nada antigo foi apagado. Ensaie a restauracao deste backup e depois rode: backup.sh --confirmar-chave"
if [ "$MANTER" = 0 ]; then
  log "fim: MANTER=0, os backups antigos ficam para o ciclo de vida do bucket"
  exit 0
fi
lista=$(listar_backups) || falha 8 "nao consegui listar o bucket"
grep -qxF "$OBJETO" <<<"$lista" || falha 8 "o backup novo nao aparece na lista do bucket; nada foi apagado"
apagar=$(printf '%s\n' "$lista" | head -n "-$MANTER")
! grep -qxF "$OBJETO" <<<"$apagar" ||
  falha 8 "o bucket tem $MANTER backups com data posterior a do novo (relogio atrasado?); nada foi apagado"
RESPOSTA=$TRABALHO_DIR/resposta-retencao
for antigo in $apagar; do
  http=$(s3 "$antigo" -X DELETE -o "$RESPOSTA" -w '%{http_code}') || true
  case $http in
    2??) log "retencao: apagado $antigo" ;;
    409)
      grep -q ObjectLocked "$RESPOSTA" || falha 8 "nao consegui apagar $antigo (HTTP 409)"
      log "retencao: $antigo esta protegido pelo bloqueio do bucket e fica ate o fim do prazo"
      ;;
    *) falha 8 "nao consegui apagar $antigo (HTTP ${http:-sem resposta})" ;;
  esac
done
rm -f "$RESPOSTA"
log "fim: $(printf '%s\n' "$lista" | wc -l) backups no bucket antes da retencao, mantidos os $MANTER mais novos"
