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
  MANTER=${MANTER:-14}
  PAUSAR_ARQUIVOS=${PAUSAR_ARQUIVOS:-1}
  TRABALHO_DIR=${TRABALHO_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/mexerica-backup}
  ESTADO_DIR=${ESTADO_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/mexerica-backup}
}

# Nome do conteiner provisorio do mongo que a restauracao usa para gravar o banco.
MONGO_TEMPORARIO=mexerica-restauracao-mongo

# Cria a pasta de trabalho (copias em claro durante a execucao) e a de estado
# (trava, marcas e chave confirmada), so para o proprio usuario.
preparar_pastas() {
  local pasta
  for pasta in "$TRABALHO_DIR" "$ESTADO_DIR"; do
    [ ! -L "$pasta" ] || falha 2 "$pasta e um link simbolico; use uma pasta comum"
    mkdir -p "$pasta"
    [ -O "$pasta" ] || falha 2 "$pasta pertence a outro usuario"
    chmod 700 "$pasta"
  done
}

# Uma trava so para o backup e a restauracao: nunca rodam dois ao mesmo tempo.
# Devolve 1 se outra execucao ja segura a trava. Comandos que deixam processo
# rodando depois de sair (docker run -d, compose up -d) recebem 9>&-, para que
# esse processo nao herde a trava.
travar() {
  exec 9>"$ESTADO_DIR/trava"
  flock -n 9
}

# Desfaz o que uma execucao anterior, morta no meio, deixou para tras: o rustfs
# pausado pelo backup, o mongo provisorio da restauracao e as copias em claro
# na pasta de trabalho. So rode com a trava na mao.
reconciliar() {
  local id pausado
  if [ -f "$ESTADO_DIR/pausado" ]; then
    id=$(cat "$ESTADO_DIR/pausado")
    if pausado=$(docker inspect -f '{{.State.Paused}}' "$id" 2>&1); then
      if [ "$pausado" = true ]; then
        docker unpause "$id" >/dev/null || return 1
        log "reconciliacao: despausei o rustfs que uma execucao anterior deixou pausado"
      fi
    elif ! printf '%s\n' "$pausado" | grep -qiE 'no such (object|container)'; then
      log "ERRO: nao consegui ver se o rustfs ($id) esta pausado: $pausado"
      return 1
    fi
    rm -f "$ESTADO_DIR/pausado"
  fi
  if docker inspect "$MONGO_TEMPORARIO" >/dev/null 2>&1; then
    docker rm -f "$MONGO_TEMPORARIO" >/dev/null || return 1
    log "reconciliacao: removi o mongo provisorio de uma restauracao anterior"
  fi
  if [ -n "$(ls -A "$TRABALHO_DIR")" ]; then
    find "$TRABALHO_DIR" -mindepth 1 -delete || return 1
    log "reconciliacao: apaguei as copias de uma execucao anterior em $TRABALHO_DIR"
  fi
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
    printf %s "$resposta" | grep -q '<IsTruncated>true</IsTruncated>' || break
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
