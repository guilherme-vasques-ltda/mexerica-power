# shellcheck shell=bash
# Funcoes comuns ao backup.sh e ao restaurar.sh. Nao rode este arquivo direto.

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

# falha CODIGO MENSAGEM: registra o erro e encerra com o codigo da etapa.
falha() {
  local codigo=$1
  shift
  log "ERRO: $*"
  exit "$codigo"
}

precisa() {
  local programa
  for programa in "$@"; do
    command -v "$programa" >/dev/null 2>&1 || falha 2 "falta o programa '$programa' (veja a secao Instalar do README)"
  done
}

exige() {
  local nome
  for nome in "$@"; do
    [ -n "${!nome:-}" ] || falha 2 "a configuracao $nome esta vazia em $CONF"
  done
}

# Le a configuracao do operador (por padrao ~/.config/mexerica-backup/backup.conf).
carregar_config() {
  CONF=${BACKUP_CONF:-${XDG_CONFIG_HOME:-$HOME/.config}/mexerica-backup/backup.conf}
  [ -r "$CONF" ] || falha 2 "configuracao nao encontrada em $CONF (copie backup.conf.exemplo para la)"
  local permissao
  permissao=$(stat -c %a "$CONF")
  case $permissao in
    ?00) ;;
    *) falha 2 "$CONF guarda a chave do bucket e tem permissao $permissao; rode: chmod 600 $CONF" ;;
  esac
  # shellcheck disable=SC1090
  . "$CONF"
  PILHA_DIR=${PILHA_DIR:-$HOME/mexerica-power/deploy/compose}
  TUNEL_DIR=${TUNEL_DIR-$HOME/cloudflared}
  DESTINO_REGIAO=${DESTINO_REGIAO:-auto}
  DESTINO_PREFIXO=${DESTINO_PREFIXO:-}
  [[ $DESTINO_PREFIXO =~ ^[A-Za-z0-9._/-]*$ ]] ||
    falha 2 "DESTINO_PREFIXO so aceita letras sem acento, numeros e . _ - /"
  local url
  for url in "${AVISO_URL_SUCESSO:-}" "${AVISO_URL_FALHA:-}"; do
    [ -z "$url" ] || [[ $url == https://* ]] || {
      AVISO_URL_SUCESSO="" AVISO_URL_FALHA=""
      falha 2 "AVISO_URL_SUCESSO e AVISO_URL_FALHA levam a credencial do servico de aviso e precisam comecar com https://; nada foi enviado"
    }
  done
  MANTER=${MANTER:-14}
  PAUSAR_ARQUIVOS=${PAUSAR_ARQUIVOS:-1}
  TRABALHO_DIR=${TRABALHO_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/mexerica-backup}
  ESTADO_DIR=${ESTADO_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/mexerica-backup}
}

# Comeco do nome do conteiner provisorio do mongo que a restauracao usa para
# gravar o banco. O nome completo leva o identificador da execucao, que tambem
# vai no rotulo ROTULO_EXECUCAO do conteiner.
MONGO_TEMPORARIO=mexerica-restauracao-mongo
ROTULO_EXECUCAO=mexerica-backup.execucao

# Arquivo que marca a pasta de trabalho como criada por este script. Sem ele, a
# limpeza nao apaga nada na pasta.
MARCA_TRABALHO=.pasta-de-trabalho-do-mexerica-backup

# Cria a pasta de trabalho (copias em claro durante a execucao) e a de estado
# (trava, marcas e chave confirmada), so para o proprio usuario. A pasta de
# trabalho so e aceita se ja tiver a marca ou estiver vazia (ai recebe a marca).
preparar_pastas() {
  local pasta
  for pasta in "$TRABALHO_DIR" "$ESTADO_DIR"; do
    [ ! -L "$pasta" ] || falha 2 "$pasta e um link simbolico; use uma pasta comum"
    mkdir -p "$pasta"
    [ -O "$pasta" ] || falha 2 "$pasta pertence a outro usuario"
    if [ "$pasta" = "$TRABALHO_DIR" ] && [ ! -f "$pasta/$MARCA_TRABALHO" ]; then
      [ -z "$(ls -A "$pasta")" ] ||
        falha 2 "$pasta nao esta vazia e nao tem a marca $MARCA_TRABALHO, entao nao foi criada por este script; nada foi mexido. Aponte TRABALHO_DIR para uma pasta vazia e so do backup"
      : >"$pasta/$MARCA_TRABALHO"
    fi
    chmod 700 "$pasta"
  done
}

# remover_mongo_provisorio EXECUCAO: remove o mongo provisorio dessa execucao,
# so se o rotulo do conteiner provar que ele e dela.
remover_mongo_provisorio() {
  local nome=$MONGO_TEMPORARIO-$1 dono
  if ! dono=$(docker inspect --type container -f "{{index .Config.Labels \"$ROTULO_EXECUCAO\"}}" "$nome" 2>&1); then
    grep -qiE 'no such (object|container)' <<<"$dono" && return 0
    log "ERRO: nao consegui ver o conteiner $nome: $dono"
    return 1
  fi
  if [ "$dono" != "$1" ]; then
    log "AVISO: o conteiner $nome nao tem o rotulo desta execucao; nao mexi nele"
    return 0
  fi
  docker rm -f "$nome" >/dev/null
}

# Uma trava so para o backup e a restauracao: nunca rodam dois ao mesmo tempo.
# Devolve 1 se outra execucao ja segura a trava. Comandos que deixam processo
# rodando depois de sair (docker run -d, compose up -d) recebem 9>&-, para que
# esse processo nao herde a trava.
travar() {
  exec 9>"$ESTADO_DIR/trava"
  flock -n 9
}

# Desfaz o que uma execucao anterior, morta no meio, deixou para tras, so quando
# ha prova de que foi ela: o rustfs que o backup registrou ter pausado, o mongo
# provisorio com o rotulo da restauracao registrada e as copias em claro com
# nome conhecido na pasta de trabalho marcada. So rode com a trava na mao.
reconciliar() {
  local id estado pausado item
  if [ -f "$ESTADO_DIR/pausado" ]; then
    id="" estado=""
    read -r id estado <"$ESTADO_DIR/pausado" || true
    if pausado=$(docker inspect -f '{{.State.Paused}}' "${id:-?}" 2>&1); then
      if [ "$pausado" = true ] && [ "$estado" != confirmada ]; then
        falha 10 "o rustfs ($id) esta pausado, mas o registro $ESTADO_DIR/pausado so mostra que uma execucao anterior ia pausa-lo, sem confirmar que pausou. A pausa pode ser de outra pessoa ou processo, entao nao mexi. Confira quem pausou (docker inspect $id); se foi o backup, rode docker unpause $id. Depois apague o registro (rm $ESTADO_DIR/pausado) e rode de novo"
      fi
      if [ "$pausado" = true ]; then
        docker unpause "$id" >/dev/null || return 1
        log "reconciliacao: despausei o rustfs que uma execucao anterior deixou pausado"
      fi
    elif ! grep -qiE 'no such (object|container)' <<<"$pausado"; then
      log "ERRO: nao consegui ver se o rustfs ($id) esta pausado: $pausado"
      return 1
    fi
    rm -f "$ESTADO_DIR/pausado"
  fi
  if [ -f "$ESTADO_DIR/mongo-provisorio" ]; then
    remover_mongo_provisorio "$(cat "$ESTADO_DIR/mongo-provisorio")" || return 1
    rm -f "$ESTADO_DIR/mongo-provisorio"
    log "reconciliacao: conferi o mongo provisorio de uma restauracao anterior"
  fi
  if [ ! -f "$TRABALHO_DIR/$MARCA_TRABALHO" ]; then
    log "AVISO: $TRABALHO_DIR nao tem a marca $MARCA_TRABALHO; nao mexi nela"
    return 0
  fi
  while IFS= read -r -d '' item; do
    case ${item##*/} in
      "$MARCA_TRABALHO") ;;
      montagem | restauracao | SOMAS.sha256 | resposta-retencao | backup-*.tar.age)
        rm -rf -- "$item" || return 1
        log "reconciliacao: apaguei $item, deixado por uma execucao anterior"
        ;;
      *) log "AVISO: $item nao foi criado pelo backup; nao mexi nele" ;;
    esac
  done < <(find "$TRABALHO_DIR" -mindepth 1 -maxdepth 1 -print0)
}

# Identificacao curta do conjunto de chaves publicas em CHAVE_PUBLICA.
chave_id() {
  # shellcheck disable=SC2086
  printf '%s\n' $CHAVE_PUBLICA | sort -u | sha256sum | cut -c1-16
}

# docker compose na pasta da pilha, sem consumir a entrada do script.
dc() { (cd "$PILHA_DIR" && docker compose "$@") </dev/null; }

# s3 CHAVE_DO_OBJETO [opcoes do curl...]: chamada assinada (SigV4) ao bucket de
# destino. A chave secreta vai ao curl pela entrada padrao, nunca pela linha de
# comando, para nao aparecer na lista de processos.
s3() {
  local objeto=$1
  shift
  local id=${DESTINO_CHAVE_ID//\\/\\\\} segredo=${DESTINO_CHAVE_SECRETA//\\/\\\\}
  id=${id//\"/\\\"}
  segredo=${segredo//\"/\\\"}
  printf 'user = "%s:%s"\n' "$id" "$segredo" |
    curl --config - --silent --show-error --fail-with-body \
      --retry 3 --retry-delay 5 --retry-connrefused --connect-timeout 20 \
      --aws-sigv4 "aws:amz:$DESTINO_REGIAO:s3" \
      "$@" "${DESTINO_ENDPOINT%/}/$DESTINO_BUCKET/$objeto"
}

# Codifica um valor para a query string: todo byte fora de A-Z a-z 0-9 - . _ ~
# vira %XX.
codificar_url() {
  local hex byte saida="" i
  hex=$(printf %s "$1" | od -An -v -tx1 | tr -d ' \n')
  for ((i = 0; i < ${#hex}; i += 2)); do
    byte=${hex:i:2}
    case $byte in
      2d | 2e | 5f | 7e | 3[0-9] | 4[1-9a-f] | 5[0-9a] | 6[1-9a-f] | 7[0-9a]) saida+=$(printf %b "\\x$byte") ;;
      *) saida+="%${byte^^}" ;;
    esac
  done
  printf %s "$saida"
}

# Lista, em ordem, os nomes dos backups no bucket (so os que o backup.sh cria).
listar_backups() {
  local depois="" resposta chaves ultima
  while :; do
    resposta=$(s3 "?list-type=2&max-keys=1000&prefix=$(codificar_url "$DESTINO_PREFIXO")$depois") || return 1
    chaves=$(printf %s "$resposta" | grep -o '<Key>[^<]*</Key>' | sed -e 's|^<Key>||' -e 's|</Key>$||' || true)
    [ -z "$chaves" ] || printf '%s\n' "$chaves"
    case $resposta in *'<IsTruncated>true</IsTruncated>'*) ;; *) break ;; esac
    ultima=$(printf %s "$chaves" | tail -n 1 |
      sed -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&quot;/"/g' -e "s/&apos;/'/g" -e 's/&amp;/\&/g')
    depois="&start-after=$(codificar_url "$ultima")"
  done | { grep -E "^${DESTINO_PREFIXO//./\\.}backup-[0-9]{8}T[0-9]{6}Z\.tar\.age$" || true; } | sort
}

# volume_em CONTEINER CAMINHO: nome do volume montado nesse caminho do conteiner.
volume_em() {
  docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Name}}{{end}}{{end}}" "$1"
}

# contar_documentos COMANDO...: uma linha "banco.colecao quantidade" por
# colecao, fora admin, local e config. COMANDO roda o mongosh dentro do mongo.
contar_documentos() {
  "$@" mongosh --quiet --eval '
    db.getMongo().getDBNames()
      .filter((n) => !["admin", "local", "config"].includes(n))
      .sort()
      .forEach((n) => {
        const banco = db.getSiblingDB(n);
        banco.getCollectionNames()
          .filter((c) => !c.startsWith("system."))
          .sort()
          .forEach((c) => print(n + "." + c + " " + banco.getCollection(c).countDocuments({})));
      });'
}

# --- Arquivos do produto fora do RustFS (Cloudflare R2, veja ../arquivos-r2.md) ---

IMAGEM_RCLONE=docker.io/rclone/rclone:1.76.0

# remoto_s3 NOME ENDPOINT REGIAO CHAVE_ID CHAVE_SECRETA: define o remoto NOME do
# rclone em variaveis de ambiente, que rclone_docker repassa ao conteiner sem
# por a chave na linha de comando.
remoto_s3() {
  local n=${1^^}
  export "RCLONE_CONFIG_${n}_TYPE=s3" "RCLONE_CONFIG_${n}_PROVIDER=Other" \
    "RCLONE_CONFIG_${n}_ENDPOINT=$2" "RCLONE_CONFIG_${n}_REGION=$3" \
    "RCLONE_CONFIG_${n}_ACCESS_KEY_ID=$4" "RCLONE_CONFIG_${n}_SECRET_ACCESS_KEY=$5" \
    "RCLONE_CONFIG_${n}_FORCE_PATH_STYLE=true" "RCLONE_CONFIG_${n}_NO_CHECK_BUCKET=true"
}

# rclone_docker CONTEINER [opcoes do docker run...] -- ARGUMENTOS DO RCLONE: roda o
# rclone na rede do CONTEINER (o rustfs da pilha), que alcanca o RustFS e a
# internet, como o usuario de quem chamou, para ler e gravar as pastas 700 dele.
# Sem root (Podman ou Docker), esse usuario e o root do conteiner; outro numero
# viraria um usuario subordinado sem acesso. Com root, e o proprio numero.
rclone_docker() {
  local rede=$1 nome usuario
  usuario="$(id -u):$(id -g)"
  if [ "$(docker info --format '{{.Host.Security.Rootless}}' 2>/dev/null)" = true ] ||
    docker info --format '{{.SecurityOptions}}' 2>/dev/null | grep -q rootless; then
    usuario=0:0
  fi
  local opcoes=(--rm --network "container:$rede" --user "$usuario" -e RCLONE_CONFIG=/dev/null)
  shift
  while [ $# -gt 0 ] && [ "$1" != -- ]; do
    opcoes+=("$1")
    shift
  done
  shift
  for nome in $(compgen -e | grep '^RCLONE_CONFIG_'); do opcoes+=(-e "$nome"); done
  docker run "${opcoes[@]}" "$IMAGEM_RCLONE" "$@" </dev/null
}

# lojas JSON: le da receita (docker compose config --format json) onde o
# backend guarda os arquivos de transferencia e as skills. Define um remoto do
# rclone com o nome de cada loja e preenche LOJA_BUCKET[nome], LOJA_ENDPOINT[nome]
# e LOJAS_FORA, com as lojas que nao estao no RustFS da pilha.
lojas() {
  local json=$1 nome prefixo bucket
  declare -gA LOJA_BUCKET=() LOJA_ENDPOINT=()
  LOJAS_FORA=()
  ambiente() { jq -r --arg k "$1" '.services.backend.environment[$k] // ""' <<<"$json"; }
  for nome in transferencias skills; do
    case $nome in
      transferencias) prefixo=NUPHOS_FILE_TRANSFER_S3 bucket=NUPHOS_FILE_TRANSFER_S3_BUCKET ;;
      skills) prefixo=ATLAS_SKILLS_S3 bucket=ATLAS_SKILLS_BUCKET ;;
    esac
    LOJA_BUCKET[$nome]=$(ambiente "$bucket")
    LOJA_ENDPOINT[$nome]=$(ambiente "${prefixo}_ENDPOINT")
    [ -n "${LOJA_BUCKET[$nome]}" ] && [ -n "${LOJA_ENDPOINT[$nome]}" ] || return 1
    remoto_s3 "$nome" "${LOJA_ENDPOINT[$nome]}" "$(ambiente "${prefixo}_REGION" | sed 's/^$/us-east-1/')" \
      "$(ambiente "${prefixo}_ACCESS_KEY_ID")" "$(ambiente "${prefixo}_SECRET_ACCESS_KEY")"
    [ "${LOJA_ENDPOINT[$nome]}" = http://rustfs:9000 ] || LOJAS_FORA+=("$nome")
  done
}
