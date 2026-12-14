#!/usr/bin/env bash
# Restaura banco, arquivos e configuracao a partir de um backup do backup.sh.
# Feito para uma maquina limpa. Por cima de um servidor existente, APAGA os
# volumes atuais do mongo e do rustfs. Antes de mudar qualquer coisa, decifra
# e confere o backup numa pasta so do usuario, mostra de onde ele veio, a data
# e o que vai ser trocado, e so continua se o operador digitar APAGAR.
# Passo a passo no README.md ao lado.
#
# Uso:
#   restaurar.sh --listar
#   restaurar.sh --chave CHAVE_PRIVADA (--ultimo | --remoto NOME | --arquivo CAMINHO) --sha256 SOMA
#   restaurar.sh ... --sem-sha256-por-minha-conta   (so sem registro do sha256; veja o README)
#   restaurar.sh ... --ensaio                       (pilha isolada: sem o endereco e as chaves ARQUIVOS_S3_ e sem o tunel do backup)
#   restaurar.sh ... --chaves-arquivos-da-pilha     (usa as linhas ARQUIVOS_S3_ do .env da pilha, nao as do backup)
#
# Codigos de saida: 0 ok, 1 erro inesperado, 2 configuracao ou uso,
# 3 download, 4 decifragem, integridade ou conteudo recusado,
# 5 cancelado pelo operador, 6 pilha ou configuracao da pilha, 7 arquivos,
# 8 banco.
set -Eeuo pipefail
umask 077

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
. "$AQUI/lib.sh"

uso() {
  sed -n 's/^#   //p' "$0" >&2
  exit 2
}

CHAVE="" ORIGEM="" VALOR="" LISTAR=0 SOMA_ESPERADA="" SEM_SHA256=0 ENSAIO=0 CHAVES_DA_PILHA=0
while [ $# -gt 0 ]; do
  case $1 in
    --listar) LISTAR=1 ;;
    --chave) CHAVE=${2:-} && shift ;;
    --ultimo) ORIGEM=ultimo ;;
    --remoto) ORIGEM=remoto VALOR=${2:-} && shift ;;
    --arquivo) ORIGEM=arquivo VALOR=${2:-} && shift ;;
    --sha256) SOMA_ESPERADA=${2:-} && shift ;;
    --sem-sha256-por-minha-conta) SEM_SHA256=1 ;;
    --ensaio) ENSAIO=1 ;;
    --chaves-arquivos-da-pilha) CHAVES_DA_PILHA=1 ;;
    *) uso ;;
  esac
  shift
done

# O docker compose da preferencia as variaveis exportadas no shell sobre o
# .env: uma ARQUIVOS_S3_ herdada levaria o ensaio aos buckets da producao, e a
# restauracao normal a um destino que nao e o do .env que ela grava. Para em vez
# de limpar em silencio.
herdadas=$(compgen -e | grep '^ARQUIVOS_S3_' | tr '\n' ' ') || true
[ -z "$herdadas" ] ||
  falha 2 "este shell exporta $herdadas; o docker compose usaria esses valores no lugar do .env (no ensaio, poderia gravar nos buckets da producao). Rode num shell sem elas (unset $herdadas); nada foi alterado"

carregar_config
precisa curl tar gzip sha256sum docker flock jq

if [ "$LISTAR" = 1 ]; then
  exige DESTINO_ENDPOINT DESTINO_BUCKET DESTINO_CHAVE_ID DESTINO_CHAVE_SECRETA
  listar_backups || falha 3 "nao consegui listar o bucket"
  exit 0
fi

{ [ -n "$CHAVE" ] && [ -n "$ORIGEM" ]; } || uso
[ "$ORIGEM" = ultimo ] || [ -n "$VALOR" ] || uso
[ -r "$CHAVE" ] || falha 2 "nao consigo ler a chave privada $CHAVE"
if [ "$SEM_SHA256" = 1 ]; then
  [ -z "$SOMA_ESPERADA" ] || uso
else
  [ -n "$SOMA_ESPERADA" ] ||
    falha 2 "falta --sha256: passe a soma que o aviso de sucesso recebeu quando este backup foi feito (veja \"Em quem a restauracao confia\" no README); nada foi alterado"
  [[ $SOMA_ESPERADA =~ ^[0-9a-fA-F]{64}$ ]] || falha 2 "--sha256 precisa ter 64 caracteres hexadecimais; nada foi alterado"
  SOMA_ESPERADA=${SOMA_ESPERADA,,}
fi
precisa age jq
[ -f "$PILHA_DIR/docker-compose.yml" ] || falha 2 "nao achei a pilha em PILHA_DIR=$PILHA_DIR (copie o codigo antes)"

preparar_pastas
travar || falha 2 "outra execucao (backup ou restauracao) ja esta rodando"
reconciliar || falha 2 "nao consegui desfazer o que uma execucao anterior deixou (veja as linhas acima)"

MARCA=$ESTADO_DIR/restauracao-incompleta
rm -f "$ESTADO_DIR/ultima-restauracao"
EXECUCAO=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
MONGO_PROVISORIO=$MONGO_TEMPORARIO-$EXECUCAO
PASTA=$TRABALHO_DIR/restauracao
C=$PASTA/conteudo
mkdir -p "$C"
PASSO=""
SUFIXO=antes-da-restauracao-$(date -u +%Y%m%dT%H%M%SZ)

encerrar() {
  local codigo=$? config
  trap - EXIT
  if [ -f "$ESTADO_DIR/mongo-provisorio" ] && remover_mongo_provisorio "$EXECUCAO" 2>/dev/null; then
    rm -f "$ESTADO_DIR/mongo-provisorio"
  fi
  rm -rf "$PASTA"
  [ "$codigo" != 0 ] && [ -n "$PASSO" ] || exit "$codigo"
  [ "$PASSO_NUMERO" -lt 7 ] || dcf stop >/dev/null 2>&1 9>&- || true
  if [ "$PASSO_NUMERO" -lt 6 ]; then
    config="A configuracao antiga (.env e tunel) nao foi tocada."
  else
    config="A configuracao antiga, se existia, esta ao lado com o sufixo .$SUFIXO."
  fi
  cat >&2 <<EOF

A RESTAURACAO PAROU NO PASSO $PASSO (codigo $codigo).
O script tentou deixar a pilha parada, mas isso nao e garantido: a marca de
restauracao incompleta so impede o backup.sh de rodar, nao impede o docker ou o
reinicio automatico de subir servicos. Antes de retomar, confira com
'docker compose ps' na pasta da pilha e pare o que estiver de pe.
$([ "$PASSO_NUMERO" -lt 4 ] || echo "O conteudo antigo dos volumes do mongo, do rustfs e dos arquivos dos bots e do Cofre pode ja ter sido apagado.")
$([ "$PASSO_NUMERO" -lt 2 ] || [ -z "$PACOTE_FORA" ] || [ "$ENSAIO" = 1 ] || echo "Os buckets de fora podem ter recebido arquivos do backup que faltavam neles; nada que ja estava la foi trocado ou apagado.")
$config

Para retomar: corrija a causa mostrada acima e rode de novo, com o mesmo backup:
  $(printf '%q ' "$0" --chave "$CHAVE" "--$([ "$ORIGEM" = arquivo ] && echo arquivo || echo remoto)" "$VALOR")$([ "$SEM_SHA256" = 1 ] && echo --sem-sha256-por-minha-conta || echo "--sha256 $SOMA_ESPERADA")$([ "$ENSAIO" = 0 ] || echo " --ensaio")$([ "$CHAVES_DA_PILHA" = 0 ] || echo " --chaves-arquivos-da-pilha")
Todos os passos sao refeitos do comeco.

Para voltar ao estado de antes: restaure, do mesmo jeito, o backup feito antes
desta restauracao (veja "Restaurar por cima de um servidor" no README).
EOF
  exit "$codigo"
}
trap encerrar EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP

passo() {
  PASSO_NUMERO=$1
  PASSO="$1/8 ($2)"
  printf 'passo: %s\nbackup: %s\nsha256: %s\n' "$PASSO" "$VALOR" "$SOMA" >"$MARCA"
  log "passo $PASSO"
}

processar_volume() {
  local pacote=$1 imagem=$2 volume=${3:-}
  local destino=(--pull=never --read-only --tmpfs "/tmp:rw,noexec,nosuid,nodev,size=32m")
  [ -z "$volume" ] || destino=(-v "$volume:/destino")
  docker run --rm "${SEM_REGISTRO[@]}" --network none "${destino[@]}" \
    -v "$pacote:/restauracao:ro" --entrypoint bash "$imagem" -euo pipefail -c '
      export LC_ALL=C
      export TMPDIR=/tmp
      arquivo=/restauracao/arquivos.tar.gz
      lista=/restauracao/arquivos.sha256
      [ -f "$lista" ]
      [ ! -s "$lista" ] || [ "$(tail -c 1 "$lista" | wc -l)" -eq 1 ]
      temporario=$(mktemp -d)
      sort -S 4M "$lista" >"$temporario/esperado"
      if [ -n "$1" ]; then
        find /destino -mindepth 1 -delete
        tar -C /destino -xzpf "$arquivo"
        cd /destino
        find . -type f -print0 | xargs -0r sha256sum | sort -S 4M >"$temporario/real"
      else
        gzip -t "$arquivo"
        somar_entrada() {
          local nome=$TAR_FILENAME soma prefixo="" quebra retorno
          soma=$(sha256sum)
          printf -v quebra "\n"
          printf -v retorno "\r"
          if [[ $nome == *\\* || $nome == *"$quebra"* || $nome == *"$retorno"* ]]; then
            prefixo="\\"
            nome=${nome//\\/\\\\}
            nome=${nome//"$quebra"/\\n}
            nome=${nome//"$retorno"/\\r}
          fi
          printf "%s%s  %s\n" "$prefixo" "${soma%% *}" "$nome"
        }
        SOMAR_ENTRADA=$(declare -f somar_entrada)
        export SOMAR_ENTRADA
        tar -xzf "$arquivo" --to-command="bash -euc \"\$SOMAR_ENTRADA; somar_entrada\"" |
          sort -S 4M >"$temporario/real"
      fi
      cmp -s "$temporario/real" "$temporario/esperado"
    ' -- "$volume" </dev/null
}

# --- Conferencias. Nada fora da pasta de trabalho muda ate o APAGAR. ---

ARQUIVO=$PASTA/backup.tar.age
if [ "$ORIGEM" = arquivo ]; then
  [ -r "$VALOR" ] || falha 2 "nao consigo ler $VALOR"
  # Soma e decifra a mesma copia, na pasta so do usuario.
  cp "$VALOR" "$ARQUIVO" || falha 2 "nao consegui copiar $VALOR para a pasta de trabalho"
  DE_ONDE="arquivo local $VALOR"
else
  exige DESTINO_ENDPOINT DESTINO_BUCKET DESTINO_CHAVE_ID DESTINO_CHAVE_SECRETA
  if [ "$ORIGEM" = ultimo ]; then
    VALOR=$(listar_backups | tail -n 1) || falha 3 "nao consegui listar o bucket"
    [ -n "$VALOR" ] || falha 3 "nao ha backup no bucket"
  fi
  DE_ONDE="bucket $DESTINO_BUCKET em $DESTINO_ENDPOINT, objeto $VALOR"
  log "baixando $VALOR"
  s3 "$VALOR" -o "$ARQUIVO" || falha 3 "nao consegui baixar $VALOR"
fi
SOMA=$(sha256sum "$ARQUIVO" | cut -d' ' -f1)
if [ "$SEM_SHA256" = 0 ] && [ "$SOMA" != "$SOMA_ESPERADA" ]; then
  falha 4 "o arquivo tem sha256 $SOMA, diferente do informado em --sha256; recusado, nada foi alterado"
fi

log "decifrando e conferindo"
age -d -i "$CHAVE" -o "$PASTA/backup.tar" "$ARQUIVO" ||
  falha 4 "nao consegui decifrar (chave errada ou arquivo alterado); nada foi alterado"
conferir_tar "o backup" -f "$PASTA/backup.tar"
tar -C "$C" --no-same-owner --no-same-permissions -xf "$PASTA/backup.tar" || falha 4 "nao consegui abrir o backup"
rm -f "$PASTA/backup.tar"
{ [ -f "$C/SOMAS.sha256" ] && [ -f "$C/MANIFESTO.txt" ]; } || falha 4 "o backup nao tem SOMAS.sha256 ou MANIFESTO.txt"
diff <(cd "$C" && find . -type f ! -path ./SOMAS.sha256 | sort) <(sed 's/^[0-9a-f]\{64\}  //' "$C/SOMAS.sha256" | sort) >/dev/null ||
  falha 4 "a lista de somas nao cobre exatamente os arquivos do backup"
(cd "$C" && sha256sum --quiet -c SOMAS.sha256) || falha 4 "as somas de verificacao do backup nao conferem"
SOMAS_VOLUMES=$(grep -E '^[0-9a-f]{64}  \./(arquivos|arquivos-bots|arquivos-cofre)/arquivos\.(tar\.gz|sha256)$' "$C/SOMAS.sha256") ||
  falha 4 "o backup nao tem somas dos volumes"
{ [ -s "$C/banco/mongo.archive.gz" ] && [ -f "$C/banco/contagem.txt" ] &&
  [ -f "$C/arquivos/arquivos.tar.gz" ] && [ -f "$C/arquivos/arquivos.sha256" ] && [ -f "$C/configuracao/env" ]; } ||
  falha 4 "o backup esta incompleto"
conferir_tar "a copia dos arquivos do rustfs" -zf "$C/arquivos/arquivos.tar.gz"
BOTS_NO_BACKUP=0
if [ -e "$C/arquivos-bots" ]; then
  { [ -f "$C/arquivos-bots/arquivos.tar.gz" ] && [ -f "$C/arquivos-bots/arquivos.sha256" ]; } ||
    falha 4 "a copia dos arquivos dos bots esta incompleta; nada foi alterado"
  conferir_tar "a copia dos arquivos dos bots" -zf "$C/arquivos-bots/arquivos.tar.gz"
  BOTS_NO_BACKUP=1
fi
COFRE_NO_BACKUP=0
if [ -e "$C/arquivos-cofre" ]; then
  { [ -f "$C/arquivos-cofre/arquivos.tar.gz" ] && [ -f "$C/arquivos-cofre/arquivos.sha256" ]; } ||
    falha 4 "a copia dos arquivos do Cofre esta incompleta; nada foi alterado"
  conferir_tar "a copia dos arquivos do Cofre" -zf "$C/arquivos-cofre/arquivos.tar.gz"
  COFRE_NO_BACKUP=1
fi
[ ! -d "$C/configuracao/tunel" ] || [ -n "$TUNEL_DIR" ] || [ "$ENSAIO" = 1 ] ||
  falha 6 "o backup tem a credencial do tunel, mas TUNEL_DIR esta vazio; nada foi alterado"

# Chaves do armazenamento de fora trocadas depois do backup: as linhas
# ARQUIVOS_S3_ do .env da pilha entram no lugar das do backup antes de qualquer
# conferencia, e o passo 6 grava o .env ja com elas, entao rodar de novo mantem
# as chaves novas. Se elas valem de fato (nao vazias, com a origem aprovada) e
# conferido na receita final, mais abaixo.
if [ "$CHAVES_DA_PILHA" = 1 ]; then
  novas=$(grep '^ARQUIVOS_S3_' "$PILHA_DIR/.env" 2>/dev/null) ||
    falha 2 "--chaves-arquivos-da-pilha: $PILHA_DIR/.env nao tem linhas ARQUIVOS_S3_; nada foi alterado"
  { { grep -v '^ARQUIVOS_S3_' "$C/configuracao/env" || true; printf '%s\n' "$novas"; } >"$C/configuracao/env.novo" &&
    mv "$C/configuracao/env.novo" "$C/configuracao/env"; } || falha 6 "nao consegui trocar as linhas ARQUIVOS_S3_; nada foi alterado"
  log "linhas ARQUIVOS_S3_ do .env da pilha no lugar das do backup"
fi

# Ensaio: a pilha fica isolada da producao. Sem o endereco e as chaves
# ARQUIVOS_S3_, os arquivos de fora vao para o RustFS desta pilha, e sem a
# credencial do tunel nada entra no endereco publico. Os nomes dos buckets
# (ARQUIVOS_S3_BALDE_*) ficam: o banco guarda o bucket de cada arquivo, e com
# outro nome os anexos restaurados nao seriam achados.
if [ "$ENSAIO" = 1 ]; then
  { { grep -Ev '^ARQUIVOS_S3_(ENDPOINT|CHAVE_ID|CHAVE_SECRETA)=' "$C/configuracao/env" || true; } >"$C/configuracao/env.novo" &&
    mv "$C/configuracao/env.novo" "$C/configuracao/env"; } || falha 6 "nao consegui tirar o endereco e as chaves ARQUIVOS_S3_; nada foi alterado"
  rm -rf "$C/configuracao/tunel"
  log "ensaio: sem o endereco e as chaves ARQUIVOS_S3_ e sem a credencial do tunel do backup; os arquivos de fora vao para o RustFS desta pilha, com os mesmos nomes de bucket"
fi

campo() { sed -n "/^$1: /{s///p;q}" "$C/MANIFESTO.txt"; }
CRIADO_EM=$(campo criado_em)
DATA_ALERTA=""
criado_s=$(date -u -d "$CRIADO_EM" +%s 2>/dev/null || echo 0)
if [ "$criado_s" -gt $(($(date -u +%s) + 3600)) ]; then
  DATA_ALERTA="  ATENCAO: a data do backup esta no futuro. Desconfie deste arquivo."
fi

# O compose precisa do .env so para ler a receita. Numa maquina limpa usa o do
# backup, sem grava-lo na pilha (a configuracao e o ultimo passo).
ENV_PILHA=$PILHA_DIR/.env
[ -f "$ENV_PILHA" ] || ENV_PILHA=$C/configuracao/env
dcr() { (cd "$PILHA_DIR" && docker compose --env-file "$ENV_PILHA" "$@") </dev/null; }
PROJETO=$(dcr config 2>/dev/null | sed -n 's/^name: //p')
[ -n "$PROJETO" ] || falha 6 "nao consegui ler a receita da pilha em $PILHA_DIR; nada foi alterado"
# O passo 6 sobe a pilha com o .env do backup e o override que ficar. O nome do
# projeto tem de ser o mesmo, senao ela sobe com volumes vazios de outro nome.
OVERRIDE_FINAL=$PILHA_DIR/docker-compose.override.yml
[ -e "$OVERRIDE_FINAL" ] || OVERRIDE_FINAL=$C/configuracao/docker-compose.override.yml
receita=(-f "$PILHA_DIR/docker-compose.yml")
[ ! -f "$OVERRIDE_FINAL" ] || receita+=(-f "$OVERRIDE_FINAL")
PROJETO_FINAL=$( (cd "$PILHA_DIR" && docker compose --env-file "$C/configuracao/env" "${receita[@]}" config) </dev/null 2>/dev/null |
  sed -n 's/^name: //p')
[ "$PROJETO_FINAL" = "$PROJETO" ] ||
  falha 6 "a pilha de hoje se chama '$PROJETO', mas com a configuracao do backup ela subiria como '${PROJETO_FINAL:-?}' (COMPOSE_PROJECT_NAME ou name: do override); ajuste para o mesmo nome e rode de novo. Nada foi alterado"

# Montagens do mongo e do rustfs, uma por linha: servico, tipo, volume real
# (ou origem) e ponto de montagem. Le o JSON do docker compose config.
montagens() {
  jq -r '. as $r | ("mongo", "rustfs") as $s | ($r.services[$s].volumes // [])[]
    | [$s, .type, (if .type == "volume" then ($r.volumes[.source].name // .source) else (.source // "") end), .target]
    | @tsv' | sort
}
{ JSON_HOJE=$(dcr config --format json) && RECEITA_HOJE=$(montagens <<<"$JSON_HOJE"); } ||
  falha 6 "nao consegui ler as montagens da receita de hoje; nada foi alterado"
JSON_FINAL=$( (cd "$PILHA_DIR" && docker compose --env-file "$C/configuracao/env" "${receita[@]}" config --format json) </dev/null) ||
  falha 6 "nao consegui ler a receita com a configuracao do backup; nada foi alterado"
RECEITA_FINAL=$(montagens <<<"$JSON_FINAL") || falha 6 "nao consegui ler as montagens da receita final; nada foi alterado"
[ "$RECEITA_HOJE" = "$RECEITA_FINAL" ] ||
  falha 6 "a receita de hoje e a que vai subir com a configuracao do backup montam volumes diferentes no mongo ou no rustfs. Hoje:
$RECEITA_HOJE
Depois:
$RECEITA_FINAL
Os dados seriam gravados num lugar e a pilha subiria com outro. Ajuste .env ou override e rode de novo. Nada foi alterado"
montagem() { awk -F'\t' -v s="$1" -v d="$2" '$1 == s && $2 == "volume" && $4 == d { print $3 }' <<<"$RECEITA_HOJE"; }
VOLUME_ARQUIVOS=$(montagem rustfs /data)
VOLUME_BANCO=$(montagem mongo /data/db)
VOLUME_BANCO_CONFIG=$(montagem mongo /data/configdb)
{ [ "$(wc -l <<<"$RECEITA_HOJE")" = 3 ] && [ -n "$VOLUME_ARQUIVOS" ] && [ -n "$VOLUME_BANCO" ] && [ -n "$VOLUME_BANCO_CONFIG" ]; } ||
  falha 6 "a receita monta no mongo e no rustfs algo diferente de um volume em /data (rustfs), /data/db e /data/configdb (mongo):
$RECEITA_HOJE
A restauracao so sabe gravar nesse formato. Nada foi alterado"
IMAGEM_RUSTFS_FINAL=$(jq -r '.services.rustfs.image // ""' <<<"$JSON_FINAL")
[ "$(imagem_normal "$IMAGEM_RUSTFS_FINAL")" = "$(imagem_normal "$(campo imagem_rustfs)")" ] ||
  falha 6 "o backup foi feito com o RustFS $(campo imagem_rustfs), e a pilha subiria com $IMAGEM_RUSTFS_FINAL. O volume do RustFS e copiado inteiro e so volta na mesma versao: ajuste a imagem na receita, ou restaure um backup feito com a versao atual. Nada foi alterado"
IMAGEM_MONGO_HOJE=$(jq -r '.services.mongo.image // ""' <<<"$JSON_HOJE")
IMAGEM_MONGO_FINAL=$(jq -r '.services.mongo.image // ""' <<<"$JSON_FINAL")
{ [ "$(imagem_normal "$IMAGEM_MONGO_FINAL")" = "$(imagem_normal "$(campo imagem_mongo)")" ] &&
  [ "$(imagem_normal "$IMAGEM_MONGO_HOJE")" = "$(imagem_normal "$IMAGEM_MONGO_FINAL")" ]; } ||
  falha 6 "o backup foi feito com o Mongo $(campo imagem_mongo); a receita de hoje, que grava o banco, usa ${IMAGEM_MONGO_HOJE:-?}, e a pilha subiria com ${IMAGEM_MONGO_FINAL:-?}. Os arquivos do banco so voltam na mesma versao: ajuste a imagem na receita, ou restaure um backup feito com a versao atual. Nada foi alterado"
# Arquivos dos bots (MEXERICA_BOT_STORAGE): volume do backend, gravado no passo 4.
{ BOTS_HOJE=$(volume_bots "$JSON_HOJE") && BOTS_FINAL=$(volume_bots "$JSON_FINAL"); } ||
  falha 6 "nao consegui ler na receita a pasta dos arquivos dos bots; nada foi alterado"
# Numa maquina limpa a receita de hoje ainda nao tem o override (vem do backup),
# entao so a final diz onde ficam os arquivos dos bots.
[ -z "$BOTS_HOJE" ] || [ "$BOTS_HOJE" = "$BOTS_FINAL" ] ||
  falha 6 "a receita de hoje e a que vai subir com a configuracao do backup montam volumes diferentes na pasta dos arquivos dos bots do backend; ajuste .env ou override e rode de novo. Nada foi alterado"
[ "$BOTS_FINAL" != "?" ] ||
  falha 6 "a pasta dos arquivos dos bots (MEXERICA_BOT_STORAGE_DIR) do backend nao e um volume nomeado; a restauracao so sabe gravar em volume. Nada foi alterado"
VOLUME_BOTS=${BOTS_FINAL%%$'\t'*}
CHAVE_VOLUME_BOTS=${BOTS_FINAL#*$'\t'}
if [ "$(campo arquivos_bots)" = sim ]; then
  [ "$BOTS_NO_BACKUP" = 1 ] || falha 4 "o manifesto diz que o backup tem os arquivos dos bots, mas a copia deles nao esta no backup; nada foi alterado"
  [ -n "$VOLUME_BOTS" ] ||
    falha 6 "o backup tem os arquivos dos bots, mas a receita nao monta um volume na pasta MEXERICA_BOT_STORAGE_DIR do backend; nada foi alterado"
else
  [ "$BOTS_NO_BACKUP" = 0 ] || falha 4 "o backup tem uma copia dos arquivos dos bots fora do manifesto; nada foi alterado"
  [ -z "$VOLUME_BOTS" ] ||
    log "AVISO: este backup e de antes de os arquivos dos bots entrarem no backup; o volume $VOLUME_BOTS fica como esta"
  VOLUME_BOTS=""
fi
# Arquivos dos Documentos do Cofre (MEXERICA_VAULT_FILES_DIR): volume do backend,
# gravado no passo 4 como o dos bots.
{ COFRE_HOJE=$(volume_cofre "$JSON_HOJE") && COFRE_FINAL=$(volume_cofre "$JSON_FINAL"); } ||
  falha 6 "nao consegui ler na receita a pasta dos arquivos do Cofre; nada foi alterado"
[ -z "$COFRE_HOJE" ] || [ "$COFRE_HOJE" = "$COFRE_FINAL" ] ||
  falha 6 "a receita de hoje e a que vai subir com a configuracao do backup montam volumes diferentes na pasta dos arquivos do Cofre do backend; ajuste .env ou override e rode de novo. Nada foi alterado"
[ "$COFRE_FINAL" != "?" ] ||
  falha 6 "a pasta dos arquivos do Cofre (MEXERICA_VAULT_FILES_DIR) do backend nao e um volume nomeado; a restauracao so sabe gravar em volume. Nada foi alterado"
VOLUME_COFRE=${COFRE_FINAL%%$'\t'*}
CHAVE_VOLUME_COFRE=${COFRE_FINAL#*$'\t'}
if [ "$(campo arquivos_cofre)" = sim ]; then
  [ "$COFRE_NO_BACKUP" = 1 ] || falha 4 "o manifesto diz que o backup tem os arquivos do Cofre, mas a copia deles nao esta no backup; nada foi alterado"
  [ -n "$VOLUME_COFRE" ] ||
    falha 6 "o backup tem os arquivos do Cofre, mas a receita nao monta um volume na pasta MEXERICA_VAULT_FILES_DIR do backend; nada foi alterado"
else
  [ "$COFRE_NO_BACKUP" = 0 ] || falha 4 "o backup tem uma copia dos arquivos do Cofre fora do manifesto; nada foi alterado"
  [ -z "$VOLUME_COFRE" ] ||
    log "AVISO: este backup e de antes de os arquivos do Cofre entrarem no backup; o volume $VOLUME_COFRE fica como esta"
  VOLUME_COFRE=""
fi
docker image inspect "$IMAGEM_MONGO_HOJE" >/dev/null 2>&1 ||
  falha 6 "a imagem do mongo nao esta disponivel localmente; obtenha a imagem da receita antes de restaurar. Nada foi alterado"
processar_volume "$C/arquivos" "$IMAGEM_MONGO_HOJE" ||
  falha 4 "a copia dos arquivos do rustfs nao confere com a lista de somas; nada foi alterado"
[ "$BOTS_NO_BACKUP" = 0 ] || processar_volume "$C/arquivos-bots" "$IMAGEM_MONGO_HOJE" ||
  falha 4 "a copia dos arquivos dos bots nao confere com a lista de somas; nada foi alterado"
[ "$COFRE_NO_BACKUP" = 0 ] || processar_volume "$C/arquivos-cofre" "$IMAGEM_MONGO_HOJE" ||
  falha 4 "a copia dos arquivos do Cofre nao confere com a lista de somas; nada foi alterado"
lojas "$JSON_FINAL" || falha 6 "nao achei na receita final onde o backend guarda os arquivos; nada foi alterado"
if [ "$ENSAIO" = 1 ] && [ "${#LOJAS_FORA[@]}" -gt 0 ]; then
  falha 2 "--ensaio: a receita final ainda manda ${LOJAS_FORA[*]} para fora do RustFS da pilha (o endereco vem do override ou da configuracao, nao do backup). Ajuste para http://rustfs:9000 e rode de novo. Nada foi alterado"
fi
# Fora do ensaio, cada loja que o backup trouxe de fora volta para fora, e so
# para fora: a receita final (o que o compose de fato entrega ao backend, depois
# de aspas, linhas repetidas e padroes) tem de mandar exatamente essas lojas a
# um endereco aprovado e com chave propria, ja conferidos pelo lojas acima. O
# RustFS da pilha so recebe arquivos de fora no ensaio.
PACOTE_FORA=$(campo arquivos_fora)
if [ "$ENSAIO" = 0 ]; then
  # shellcheck disable=SC2086
  pacote=$(printf '%s\n' $PACOTE_FORA | sort -u | tr '\n' ' ')
  final=$(printf '%s\n' "${LOJAS_FORA[@]}" | sort -u | tr '\n' ' ')
  [ "$CHAVES_DA_PILHA" = 0 ] || [ -n "$PACOTE_FORA" ] ||
    falha 2 "--chaves-arquivos-da-pilha: este backup nao tem arquivos fora da pilha; rode sem a opcao. Nada foi alterado"
  [ "$pacote" = "$final" ] ||
    falha 6 "o backup guardava fora da pilha: ${PACOTE_FORA:-nada}; a receita final manda para fora: ${LOJAS_FORA[*]:-nada}. Com ARQUIVOS_S3_ENDPOINT, ARQUIVOS_S3_CHAVE_ID ou ARQUIVOS_S3_CHAVE_SECRETA vazios de fato (aspas vazias ou uma linha vazia depois), os arquivos iriam para o RustFS da pilha e o backend procuraria no lugar errado. Corrija as linhas ARQUIVOS_S3_ (com --chaves-arquivos-da-pilha, as do .env da pilha) ou, para restaurar no RustFS de uma pilha de teste, use --ensaio. Nada foi alterado"
fi
for loja in $PACOTE_FORA; do
  [ -d "$C/arquivos-fora/$loja" ] || falha 4 "o manifesto lista $loja em arquivos_fora, mas o backup nao tem a pasta dela; nada foi alterado"
done
fora=""
for pasta in "$C"/arquivos-fora/*/; do
  [ -d "$pasta" ] || continue
  loja=$(basename "$pasta")
  { [ -n "${LOJA_BUCKET[$loja]:-}" ] && [[ " $PACOTE_FORA " == *" $loja "* ]]; } ||
    falha 4 "o backup tem arquivos de uma loja desconhecida ou fora do manifesto ($loja); nada foi alterado"
  if [ "$ENSAIO" = 1 ]; then
    fora+="  - por fim, gravar $(find "$pasta" -type f | wc -l) arquivos de $loja no bucket ${LOJA_BUCKET[$loja]} do RustFS desta pilha"$'\n'
  else
    fora+="  - antes de tocar nos volumes: conferir que consegue gravar no bucket ${LOJA_BUCKET[$loja]} em ${LOJA_ENDPOINT[$loja]} e enviar a ele $(find "$pasta" -type f | wc -l) arquivos de $loja. Nao troca nem apaga o que ja estiver la: se um objeto ja existir com outro conteudo, para sem tocar no mongo e no rustfs"$'\n'
  fi
done
volumes=""
apagados=("rustfs:/data $VOLUME_ARQUIVOS" "mongo:/data/db $VOLUME_BANCO" "mongo:/data/configdb $VOLUME_BANCO_CONFIG")
[ -z "$VOLUME_BOTS" ] || apagados+=("backend:arquivos-dos-bots $VOLUME_BOTS")
[ -z "$VOLUME_COFRE" ] || apagados+=("backend:arquivos-do-cofre $VOLUME_COFRE")
for v in "${apagados[@]}"; do
  nome=${v#* }
  if caminho=$(docker volume inspect -f '{{.Mountpoint}}' "$nome" 2>/dev/null); then
    volumes+="  - APAGAR todo o conteudo do volume $nome (${v%% *}), que existe hoje em $caminho"$'\n'
  else
    volumes+="  - criar o volume $nome (${v%% *}), que nao existe hoje"$'\n'
  fi
done
if [ -e "$PILHA_DIR/docker-compose.override.yml" ]; then
  OVERRIDE="manter o docker-compose.override.yml atual"
elif [ -f "$C/configuracao/docker-compose.override.yml" ]; then
  OVERRIDE="criar $PILHA_DIR/docker-compose.override.yml a partir do backup"
else
  OVERRIDE="seguir sem docker-compose.override.yml"
fi
rodando=$(docker ps -q --filter "label=com.docker.compose.project=$PROJETO" | wc -l)

cat >&2 <<EOF

Backup decifrado e conferido.
  origem: $DE_ONDE
  sha256 do arquivo cifrado: $SOMA
  criado em: $CRIADO_EM (UTC)
$DATA_ALERTA
  chave publica usada: $(campo chave_publica_id)
  imagens: $(campo imagem_mongo), $(campo imagem_rustfs)
  colecoes: $(wc -l <"$C/banco/contagem.txt"), arquivos: $(wc -l <"$C/arquivos/arquivos.sha256")$([ "$BOTS_NO_BACKUP" = 0 ] || echo ", arquivos dos bots: $(wc -l <"$C/arquivos-bots/arquivos.sha256")")$([ "$COFRE_NO_BACKUP" = 0 ] || echo ", arquivos do Cofre: $(wc -l <"$C/arquivos-cofre/arquivos.sha256")")

$([ "$SEM_SHA256" = 1 ] && echo "  ATENCAO: sem --sha256, nada prova que este arquivo foi feito pelo servidor." || echo "  o sha256 confere com o informado em --sha256")

A restauracao vai, nesta maquina:
  - parar a pilha $PROJETO ($rodando conteineres rodando agora)
$([ "$ENSAIO" = 1 ] || printf %s "$fora")$volumes  - gravar neles o banco e os arquivos do backup
  - $([ -f "$PILHA_DIR/.env" ] && echo "trocar $PILHA_DIR/.env (o atual fica como .env.$SUFIXO)" || echo "criar $PILHA_DIR/.env")
  - $OVERRIDE
$([ ! -d "$C/configuracao/tunel" ] || { [ -e "$TUNEL_DIR" ] && echo "  - trocar a pasta do tunel $TUNEL_DIR (a atual fica com o sufixo .$SUFIXO)" || echo "  - criar a pasta do tunel $TUNEL_DIR"; })
  - subir o mongo e o rustfs e conferir
$([ "$ENSAIO" = 0 ] || printf %s "$fora")
EOF
if [ "$SEM_SHA256" = 1 ]; then
  cat >&2 <<EOF

RISCO: voce pediu para restaurar sem o sha256 registrado. Quem consegue gravar no
bucket (ou trocar o arquivo local) consegue montar um backup falso que decifra
com a sua chave, com .env, override e tunel escolhidos por ele. So siga se nao
existe registro do sha256 e voce aceita esse risco.
Para aceitar, digite SEM SHA256 e Enter. Qualquer outra resposta cancela.
EOF
  read -r resposta || resposta=""
  [ "$resposta" = "SEM SHA256" ] || falha 5 "cancelado; nada foi alterado"
  log "AVISO: restauracao sem sha256 aceita pelo operador"
fi
printf '\nPara continuar, digite APAGAR e Enter. Qualquer outra resposta cancela.\n' >&2
read -r resposta || resposta=""
[ "$resposta" = APAGAR ] || falha 5 "cancelado; nada foi alterado"

# --- Daqui em diante muda a maquina. Uma falha tenta deixar a pilha parada. ---

passo 1 "parar a pilha"
dcr down >/dev/null || falha 6 "docker compose down falhou"

# Os buckets de fora vem antes dos volumes: uma chave sem permissao, um bucket
# que falta ou um objeto que ja existe com outro conteudo param a restauracao
# com o mongo e o rustfs intactos. O envio so acrescenta: nada e trocado nem
# apagado la.
passo 2 "preparar os buckets de fora"
if [ "$ENSAIO" = 0 ]; then
  for loja in "${LOJAS_FORA[@]}"; do
    sonda="$loja:${LOJA_BUCKET[$loja]}/.mexerica-restauracao-$EXECUCAO"
    { rclone_docker "" -- touch "$sonda" && rclone_docker "" -- deletefile "$sonda"; } ||
      falha 7 "nao consegui gravar e apagar um objeto de teste no bucket ${LOJA_BUCKET[$loja]} ($loja); confira o bucket e a permissao da chave. O mongo e o rustfs nao foram tocados"
  done
  for loja in "${LOJAS_FORA[@]}"; do
    codigo=0
    copiar_sem_trocar "" -v "$C/arquivos-fora/$loja:/copia:ro" -- /copia "$loja:${LOJA_BUCKET[$loja]}" || codigo=$?
    case $codigo in
      0) log "arquivos fora da pilha enviados e conferidos ($loja): $(find "$C/arquivos-fora/$loja" -type f | wc -l)" ;;
      3) falha 7 "o bucket ${LOJA_BUCKET[$loja]} ja tem objetos com conteudo diferente do backup (acima); nada foi trocado nem apagado nele, e o mongo e o rustfs nao foram tocados. Confira cada objeto antes de decidir" ;;
      *) falha 7 "nao consegui enviar ou conferir os arquivos de $loja no bucket ${LOJA_BUCKET[$loja]}; o mongo e o rustfs nao foram tocados" ;;
    esac
  done
fi

passo 3 "criar os conteineres do mongo e do rustfs, sem subir"
dcr create mongo rustfs >/dev/null || falha 6 "docker compose create falhou"
MONGO=$(dcr ps -aq mongo)
RUSTFS=$(dcr ps -aq rustfs)
{ [ -n "$MONGO" ] && [ -n "$RUSTFS" ]; } || falha 6 "nao achei os conteineres criados"
IMAGEM_MONGO=$(docker inspect -f '{{.Config.Image}}' "$MONGO")
{ [ "$(volume_em "$RUSTFS" /data)" = "$VOLUME_ARQUIVOS" ] &&
  [ "$(volume_em "$MONGO" /data/db)" = "$VOLUME_BANCO" ] &&
  [ "$(volume_em "$MONGO" /data/configdb)" = "$VOLUME_BANCO_CONFIG" ]; } ||
  falha 6 "os conteineres criados nao montam os volumes mostrados antes do APAGAR; nenhum volume foi apagado"

(cd "$C" && sha256sum --quiet --strict -c <<<"$SOMAS_VOLUMES") ||
  falha 7 "as copias dos volumes mudaram depois da conferencia; nenhum volume foi apagado"

passo 4 "arquivos"
processar_volume "$C/arquivos" "$IMAGEM_MONGO" "$VOLUME_ARQUIVOS" ||
  falha 7 "nao consegui gravar ou conferir os arquivos"
log "arquivos gravados e conferidos: $(wc -l <"$C/arquivos/arquivos.sha256")"
if [ -n "$VOLUME_BOTS" ]; then
  # O backend nao e criado aqui (pede a imagem dele): numa maquina limpa o volume
  # nasce agora, com os rotulos do compose, para a pilha usa-lo ao subir.
  docker volume inspect "$VOLUME_BOTS" >/dev/null 2>&1 </dev/null ||
    docker volume create --label "com.docker.compose.project=$PROJETO" \
      --label "com.docker.compose.volume=$CHAVE_VOLUME_BOTS" "$VOLUME_BOTS" >/dev/null </dev/null ||
    falha 7 "nao consegui criar o volume $VOLUME_BOTS dos arquivos dos bots"
  processar_volume "$C/arquivos-bots" "$IMAGEM_MONGO" "$VOLUME_BOTS" ||
    falha 7 "nao consegui gravar ou conferir os arquivos dos bots"
  log "arquivos dos bots gravados e conferidos: $(wc -l <"$C/arquivos-bots/arquivos.sha256")"
fi
if [ -n "$VOLUME_COFRE" ]; then
  docker volume inspect "$VOLUME_COFRE" >/dev/null 2>&1 </dev/null ||
    docker volume create --label "com.docker.compose.project=$PROJETO" \
      --label "com.docker.compose.volume=$CHAVE_VOLUME_COFRE" "$VOLUME_COFRE" >/dev/null </dev/null ||
    falha 7 "nao consegui criar o volume $VOLUME_COFRE dos arquivos do Cofre"
  # O tar como root guarda e devolve dono e permissao de cada arquivo (o usuario do
  # backend, que grava ali), e a pasta de cima fica com o dono que tinha no backup.
  processar_volume "$C/arquivos-cofre" "$IMAGEM_MONGO" "$VOLUME_COFRE" ||
    falha 7 "nao consegui gravar ou conferir os arquivos do Cofre"
  log "arquivos do Cofre gravados e conferidos: $(wc -l <"$C/arquivos-cofre/arquivos.sha256")"
fi

passo 5 "banco"
BANCO=(-v "$VOLUME_BANCO:/data/db" -v "$VOLUME_BANCO_CONFIG:/data/configdb")
docker run --rm "${SEM_REGISTRO[@]}" --network none "${BANCO[@]}" --entrypoint sh "$IMAGEM_MONGO" \
  -c 'find /data/db /data/configdb -mindepth 1 -delete' </dev/null || falha 8 "nao consegui limpar o volume do banco"
# Um mongo provisorio, sem rede, grava o banco; a pilha so sobe no passo 6. O
# rotulo e a marca provam que ele e desta execucao, para a limpeza. A pilha so
# sobe no passo 7.
printf '%s\n' "$EXECUCAO" >"$ESTADO_DIR/mongo-provisorio"
docker run -d "${SEM_REGISTRO[@]}" --name "$MONGO_PROVISORIO" --label "$ROTULO_EXECUCAO=$EXECUCAO" --network none "${BANCO[@]}" \
  -e GLIBC_TUNABLES=glibc.pthread.rseq=1 "$IMAGEM_MONGO" --bind_ip 127.0.0.1 >/dev/null </dev/null 9>&- ||
  falha 8 "nao consegui iniciar o mongo provisorio"
for _ in $(seq 120); do
  docker exec "$MONGO_PROVISORIO" mongosh --quiet --eval 'db.hello().ok' >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$MONGO_PROVISORIO" mongosh --quiet --eval 'db.hello().ok' >/dev/null 2>&1 || falha 8 "o mongo provisorio nao respondeu"
oplog=()
[ "$(campo oplog)" != sim ] || oplog=(--oplogReplay)
docker exec -i "$MONGO_PROVISORIO" mongorestore --quiet --archive --gzip --drop "${oplog[@]}" \
  <"$C/banco/mongo.archive.gz" || falha 8 "o mongorestore falhou"
contar_documentos docker exec "$MONGO_PROVISORIO" >"$PASTA/contagem-restaurada.txt" </dev/null ||
  falha 8 "nao consegui contar os documentos restaurados"
if diff -u "$C/banco/contagem.txt" "$PASTA/contagem-restaurada.txt" >&2; then
  log "banco gravado: a contagem de documentos de cada colecao confere com a do backup"
elif [ ${#oplog[@]} -eq 0 ]; then
  falha 8 "a contagem de documentos restaurada (acima) nao confere com a do backup"
else
  log "AVISO: a contagem acima difere da tirada no inicio do backup. Com oplog, documentos gravados durante o backup explicam uma pequena diferenca."
fi
{ docker stop "$MONGO_PROVISORIO" >/dev/null && docker rm "$MONGO_PROVISORIO" >/dev/null; } ||
  falha 8 "nao consegui parar o mongo provisorio"
rm -f "$ESTADO_DIR/mongo-provisorio"

passo 6 "configuracao"
# O .env novo entra por troca atomica: uma parada no meio deixa o antigo ou o
# novo no lugar, nunca a pilha sem .env.
install -m 600 "$C/configuracao/env" "$PILHA_DIR/.env.novo" || falha 6 "nao consegui gravar $PILHA_DIR/.env.novo"
[ ! -e "$PILHA_DIR/.env" ] || cp -p "$PILHA_DIR/.env" "$PILHA_DIR/.env.$SUFIXO" ||
  falha 6 "nao consegui guardar o .env atual como .env.$SUFIXO"
mv -f "$PILHA_DIR/.env.novo" "$PILHA_DIR/.env" || falha 6 "nao consegui trocar $PILHA_DIR/.env"
ENV_PILHA=$PILHA_DIR/.env
if [ ! -e "$PILHA_DIR/docker-compose.override.yml" ] && [ -f "$C/configuracao/docker-compose.override.yml" ]; then
  install -m 600 "$C/configuracao/docker-compose.override.yml" "$PILHA_DIR/docker-compose.override.yml" ||
    falha 6 "nao consegui gravar o docker-compose.override.yml"
fi
if [ -d "$C/configuracao/tunel" ]; then
  [ ! -e "$TUNEL_DIR" ] || mv "$TUNEL_DIR" "$TUNEL_DIR.$SUFIXO"
  mkdir -p "$(dirname "$TUNEL_DIR")"
  { cp -R "$C/configuracao/tunel" "$TUNEL_DIR" && chmod -R go-rwx "$TUNEL_DIR"; } || falha 6 "nao consegui gravar $TUNEL_DIR"
fi
log "configuracao gravada"

# Daqui em diante (subida, conferencia, limpeza de falha e o comando impresso
# no fim) tudo usa os mesmos arquivos e o mesmo .env que a conferencia validou:
# -f e --env-file explicitos valem mais que um COMPOSE_FILE no .env.
arquivos="-f docker-compose.yml"
[ ! -f "$PILHA_DIR/docker-compose.override.yml" ] || arquivos+=" -f docker-compose.override.yml"
read -ra receita <<<"$arquivos"
dcf() { (cd "$PILHA_DIR" && docker compose --env-file "$PILHA_DIR/.env" "${receita[@]}" "$@") </dev/null; }
passo 7 "subir o mongo e o rustfs e conferir"
dcf up -d --wait --wait-timeout 300 mongo rustfs >/dev/null 9>&- || falha 6 "o mongo ou o rustfs nao ficou saudavel"
{ [ "$(volume_em "$(dcf ps -q rustfs)" /data)" = "$VOLUME_ARQUIVOS" ] &&
  [ "$(volume_em "$(dcf ps -q mongo)" /data/db)" = "$VOLUME_BANCO" ] &&
  [ "$(volume_em "$(dcf ps -q mongo)" /data/configdb)" = "$VOLUME_BANCO_CONFIG" ]; } ||
  falha 6 "o mongo ou o rustfs subiu com um volume diferente do que recebeu o backup"
contar_documentos dcf exec -T mongo >"$PASTA/contagem-final.txt" || falha 8 "nao consegui contar os documentos depois de subir"
diff -u "$PASTA/contagem-restaurada.txt" "$PASTA/contagem-final.txt" >&2 ||
  falha 8 "a contagem mudou entre a gravacao e a subida do mongo"
MOTOR=$(docker info -f '{{.ID}}' 2>/dev/null </dev/null) || MOTOR=""
MONGO_FINAL=$(docker inspect -f '{{.Id}}' "$(dcf ps -q mongo)" 2>/dev/null) || MONGO_FINAL=""
if [ -n "$MOTOR" ] && [ -n "$MONGO_FINAL" ]; then
  printf 'motor=%s\nmongo=%s\n' "$MOTOR" "$MONGO_FINAL" >"$ESTADO_DIR/ultima-restauracao"
else
  log "AVISO: nao registrei o motor e o mongo desta restauracao; o bloco que apaga o volume do Redis (producao.md) vai recusar"
fi

# So no ensaio: os arquivos que o backup trouxe de fora vao para o RustFS desta
# pilha de teste. Fora do ensaio eles ja foram para fora no passo 2.
passo 8 "arquivos de fora no RustFS do ensaio"
if [ "$ENSAIO" = 1 ]; then
  RUSTFS=$(dcf ps -q rustfs)
  for pasta in "$C"/arquivos-fora/*/; do
    [ -d "$pasta" ] || continue
    loja=$(basename "$pasta")
    # O remoto pula a checagem do bucket (NO_CHECK_BUCKET), e com ela o mkdir nao
    # cria nada: so aqui ela volta, para o bucket com o nome do backup nascer.
    (export "RCLONE_CONFIG_${loja^^}_NO_CHECK_BUCKET=false" && rclone_docker "$RUSTFS" -- mkdir "$loja:${LOJA_BUCKET[$loja]}") ||
      falha 7 "nao consegui criar o bucket ${LOJA_BUCKET[$loja]} no RustFS da pilha"
    rclone_docker "$RUSTFS" -v "$pasta:/copia:ro" -- copy /copia "$loja:${LOJA_BUCKET[$loja]}" --quiet ||
      falha 7 "nao consegui gravar os arquivos de $loja no bucket ${LOJA_BUCKET[$loja]}"
    rclone_docker "$RUSTFS" -v "$pasta:/copia:ro" -- check /copia "$loja:${LOJA_BUCKET[$loja]}" --one-way --download --quiet ||
      falha 7 "os arquivos de $loja no bucket ${LOJA_BUCKET[$loja]} nao conferem com o backup"
    log "arquivos fora da pilha gravados e conferidos no RustFS do ensaio ($loja): $(find "$pasta" -type f | wc -l)"
  done
fi

rm -f "$MARCA"
PASSO=""
if [ "$ENSAIO" = 1 ]; then
  log "ensaio concluido: o mongo e o RustFS desta pilha tem o backup. O .env gravado nao tem o endereco nem as chaves ARQUIVOS_S3_, nem o tunel. Confira o que precisar e apague tudo desta maquina (README, Ensaio de restauracao)"
  exit 0
fi
log "restauracao concluida. Suba o resto com: cd $PILHA_DIR && docker compose --env-file .env $arquivos up -d --build --wait --wait-timeout 600"
