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
  MANTER=${MANTER:-14}
  PAUSAR_ARQUIVOS=${PAUSAR_ARQUIVOS:-1}
  TRABALHO_DIR=${TRABALHO_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/mexerica-backup}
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

# Lista, em ordem, os nomes dos backups no bucket (so os que o backup.sh cria).
listar_backups() {
  local depois="" resposta chaves prefixo_url
  prefixo_url=$(printf %s "$DESTINO_PREFIXO" | sed 's|/|%2F|g')
  while :; do
    resposta=$(s3 "?list-type=2&max-keys=1000&prefix=$prefixo_url$depois") || return 1
    chaves=$(printf %s "$resposta" | grep -o '<Key>[^<]*</Key>' | sed -e 's|^<Key>||' -e 's|</Key>$||' || true)
    [ -z "$chaves" ] || printf '%s\n' "$chaves"
    printf %s "$resposta" | grep -q '<IsTruncated>true</IsTruncated>' || break
    depois="&start-after=$(printf %s "$chaves" | tail -n 1 | sed 's|/|%2F|g')"
  done | { grep -E "^${DESTINO_PREFIXO}backup-[0-9]{8}T[0-9]{6}Z\.tar\.age$" || true; } | sort
}

# volume_em CONTEINER CAMINHO: nome do volume montado nesse caminho do conteiner.
volume_em() {
  docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Name}}{{end}}{{end}}" "$1"
}

# Uma linha "banco.colecao quantidade" por colecao, fora admin, local e config.
contar_documentos() {
  dc exec -T mongo mongosh --quiet --eval '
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
