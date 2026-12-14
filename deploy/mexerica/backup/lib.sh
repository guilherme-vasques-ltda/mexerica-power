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

# Opcao de todo docker run que leva banco ou arquivos pela saida: sem ela, o
# Podman sob o systemd (driver journald) grava essa saida no journal do servico,
# o que deixa uma copia dos arquivos no journal e faz o journald descartar as
# linhas do proprio backup (inclusive a do sha256) por excesso de mensagens.
SEM_REGISTRO=(--log-driver none)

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

# Uma trava so para o backup, a restauracao e a troca dos arquivos (arquivos-r2.sh):
# nunca rodam dois ao mesmo tempo.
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

# imagem_normal IMAGEM: a mesma imagem escrita de um jeito so, para comparar a
# do manifesto (docker inspect; o Podman devolve docker.io/library/mongo:8.0.32)
# com a da receita (mongo:8.0.32).
imagem_normal() {
  local imagem=${1#index.docker.io/}
  imagem=${imagem#docker.io/}
  printf '%s' "${imagem#library/}"
}

# volume_em CONTEINER CAMINHO: nome do volume montado nesse caminho do conteiner.
volume_em() {
  docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Name}}{{end}}{{end}}" "$1"
}

# conferir_tar DESCRICAO OPCOES_DO_TAR...: recusa o pacote se ele tiver link,
# arquivo especial, caminho absoluto ou "..". So le a lista; nao extrai nada.
conferir_tar() {
  local descricao=$1 tipos nomes
  shift
  tipos=$(tar -tv --quoting-style=escape "$@" | cut -c1 | sort -u | tr -d '\n') ||
    falha 4 "nao consegui ler $descricao; nada foi alterado"
  case $tipos in *[!d-]*) falha 4 "$descricao tem link ou arquivo especial; recusado, nada foi alterado" ;; esac
  nomes=$(tar -t --quoting-style=escape "$@") || falha 4 "nao consegui ler $descricao; nada foi alterado"
  ! grep -Eq '^/|(^|/)\.\.(/|$)' <<<"$nomes" ||
    falha 4 "$descricao tem caminho absoluto ou com '..'; recusado, nada foi alterado"
}

# volume_da_pasta VARIAVEL JSON: volume e chave dele na receita (separados por
# tab) montado na pasta que a VARIAVEL do backend aponta. Vazio se a receita nao
# tem essa pasta; "?" se a pasta nao e um volume nomeado.
volume_da_pasta() {
  jq -r --arg var "$1" '. as $r | ($r.services.backend.environment[$var] // "") as $d
    | if $d == "" then "" else
        ([($r.services.backend.volumes // [])[] | select(.target == $d)][0] // null) as $v
        | if $v != null and $v.type == "volume" then "\($r.volumes[$v.source].name // $v.source)\t\($v.source)" else "?" end
      end' <<<"$2"
}

# volume_bots JSON: o volume dos arquivos dos bots (MEXERICA_BOT_STORAGE_DIR).
volume_bots() { volume_da_pasta MEXERICA_BOT_STORAGE_DIR "$1"; }

# volume_cofre JSON: o volume dos arquivos dos Documentos do Cofre
# (MEXERICA_VAULT_FILES_DIR), ja cifrados no aparelho de cada pessoa.
volume_cofre() { volume_da_pasta MEXERICA_VAULT_FILES_DIR "$1"; }

# copiar_bots VOLUME IMAGEM PASTA: copia o volume dos arquivos dos bots para
# PASTA/arquivos.tar.gz, sem os .<nome>.partial (envios ainda no meio; o backend
# so troca um arquivo pronto por rename), e escreve PASTA/arquivos.sha256 a
# partir da propria copia, para a soma valer para o que foi guardado mesmo com o
# backend gravando ao lado. Para (codigo 4) antes de abrir a copia se ela tiver
# link ou arquivo especial, que a restauracao recusaria: o backup falha no dia
# dele, nao no dia de restaurar. O tar sai 1 quando um arquivo muda ou some
# durante a leitura; isso nao e erro aqui.
copiar_bots() { copiar_volume "$1" "$2" "$3" "a copia dos arquivos dos bots ($1)"; }

# copiar_volume VOLUME IMAGEM PASTA DESCRICAO: como copiar_bots, para qualquer
# volume de arquivos do backend gravado do mesmo jeito (.<nome>.partial e rename):
# os dos bots e os dos Documentos do Cofre.
copiar_volume() {
  local volume=$1 imagem=$2 pasta=$3 descricao=$4
  docker run --rm "${SEM_REGISTRO[@]}" --network none -v "$volume:/origem:ro" --entrypoint sh "$imagem" -c \
    'tar -C /origem --exclude=".*.partial" --warning=no-file-changed --warning=no-file-removed -cf - .; [ $? -le 1 ]' \
    </dev/null | gzip -1 >"$pasta/arquivos.tar.gz" || return 1
  conferir_tar "$descricao" -zf "$pasta/arquivos.tar.gz"
  mkdir "$pasta/conferencia" || return 1
  tar -C "$pasta/conferencia" --no-same-owner -xzf "$pasta/arquivos.tar.gz" || return 1
  (cd "$pasta/conferencia" && find . -type f -print0 | sort -z | xargs -0r sha256sum) >"$pasta/arquivos.sha256" || return 1
  chmod -R u+rwX "$pasta/conferencia" && rm -rf "$pasta/conferencia"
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

# Conferencia de destino e chave (../conferir-arquivos.sh), a mesma que o
# servico guarda-arquivos do override faz antes de o backend subir.
DIR_LIB=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# Variaveis do backend que dizem onde e com que chave ficam os arquivos de
# transferencia e as skills.
VARIAVEIS_ARQUIVOS=(
  MEXERICA_FILE_TRANSFER_S3_BUCKET NUPHOS_FILE_TRANSFER_S3_BUCKET
  MEXERICA_FILE_TRANSFER_S3_ENDPOINT NUPHOS_FILE_TRANSFER_S3_ENDPOINT
  MEXERICA_FILE_TRANSFER_S3_PUBLIC_ENDPOINT NUPHOS_FILE_TRANSFER_S3_PUBLIC_ENDPOINT
  MEXERICA_FILE_TRANSFER_S3_ACCESS_KEY_ID NUPHOS_FILE_TRANSFER_S3_ACCESS_KEY_ID
  MEXERICA_FILE_TRANSFER_S3_SECRET_ACCESS_KEY NUPHOS_FILE_TRANSFER_S3_SECRET_ACCESS_KEY
  MEXERICA_SKILLS_BUCKET ATLAS_SKILLS_BUCKET
  MEXERICA_SKILLS_S3_ENDPOINT ATLAS_SKILLS_S3_ENDPOINT
  MEXERICA_SKILLS_S3_ACCESS_KEY_ID ATLAS_SKILLS_S3_ACCESS_KEY_ID
  MEXERICA_SKILLS_S3_SECRET_ACCESS_KEY ATLAS_SKILLS_S3_SECRET_ACCESS_KEY
)

# Marca, na pasta da pilha, de uma troca de armazenamento em andamento
# (arquivos-r2.sh --comecar ate --concluir). Com ela, o backup nao roda.
# shellcheck disable=SC2034
MARCA_TROCA=.troca-de-armazenamento

# Segundos de espera depois de parar o backend antes de copiar: os enderecos
# assinados que ele ja entregou valem 15 minutos e parar o backend nao os
# cancela. Um minuto a mais de folga.
# shellcheck disable=SC2034
ESPERA_ASSINADOS=960

# conferir_arquivos JSON: roda ../conferir-arquivos.sh com as variaveis que a
# receita (docker compose config --format json) passa ao backend e ao RustFS e
# com a lista de origens aprovadas da pasta da pilha (nunca a de um backup).
# As chaves vao pelo ambiente, nunca pela linha de comando.
conferir_arquivos() {
  (
    local n
    for n in "${VARIAVEIS_ARQUIVOS[@]}"; do
      export "$n=$(jq -r --arg k "$n" '.services.backend.environment[$k] // ""' <<<"$1")"
    done
    for n in RUSTFS_ACCESS_KEY RUSTFS_SECRET_KEY; do
      export "$n=$(jq -r --arg k "$n" '.services.rustfs.environment[$k] // ""' <<<"$1")"
    done
    export ORIGENS_APROVADAS=$PILHA_DIR/arquivos-origens-aprovadas
    sh "$DIR_LIB/../conferir-arquivos.sh"
  )
}

# conferir_aplicada JSON CONTEINER: confere que o backend CONTEINER foi criado
# com os mesmos enderecos, buckets e chaves de arquivos que a receita JSON tem
# hoje. Mostra so o nome das variaveis diferentes, nunca o valor.
conferir_aplicada() {
  local aplicado n diferentes=()
  aplicado=$(docker inspect -f '{{json .Config.Env}}' "$2") || return 1
  for n in "${VARIAVEIS_ARQUIVOS[@]}"; do
    [ "$(jq -r --arg k "$n" '.services.backend.environment[$k] // ""' <<<"$1")" = \
      "$(jq -r --arg k "$n" '[.[] | select(startswith($k + "="))][0] // "" | sub("^[^=]*="; "")' <<<"$aplicado")" ] ||
      diferentes+=("$n")
  done
  [ ${#diferentes[@]} -gt 0 ] || return 0
  log "ERRO: o backend foi criado com valores diferentes dos do .env de hoje em: ${diferentes[*]}"
  return 1
}

# copiar_sem_trocar CONTEINER [opcoes do docker run...] -- ORIGEM DESTINO: copia
# com o rclone sem trocar nenhum objeto que ja exista no destino com outro
# conteudo, e confere a copia. As duas conferencias baixam e comparam o conteudo
# (--download): objeto sem MD5, como o enviado em partes, nao passa so pelo tamanho. Objeto igual nos dois lados nao e copiado de
# novo, entao uma copia parada no meio pode ser repetida. Devolve 3 e lista as
# colisoes se houver alguma; 1 em outro erro.
copiar_sem_trocar() {
  local rede=$1 opcoes=() colisoes
  shift
  while [ "$1" != -- ]; do
    opcoes+=("$1")
    shift
  done
  shift
  colisoes=$(rclone_docker "$rede" "${opcoes[@]}" -- check "$1" "$2" --one-way --download --differ - --quiet 2>/dev/null) || true
  if [ -n "$colisoes" ]; then
    log "ERRO: estes objetos ja existem em $2 com conteudo diferente do de $1; nada foi trocado:"
    printf '  %s\n' "$colisoes" >&2
    return 3
  fi
  rclone_docker "$rede" "${opcoes[@]}" -- copy "$1" "$2" --immutable --checksum --quiet || return 1
  rclone_docker "$rede" "${opcoes[@]}" -- check "$1" "$2" --one-way --download --quiet
}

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
# internet, ou na rede padrao com CONTEINER vazio (so a internet), como o
# usuario de quem chamou, para ler e gravar as pastas 700 dele.
# Sem root (Podman ou Docker), esse usuario e o root do conteiner; outro numero
# viraria um usuario subordinado sem acesso. Com root, e o proprio numero.
rclone_docker() {
  local rede=$1 nome usuario
  usuario="$(id -u):$(id -g)"
  if [ "$(docker info --format '{{.Host.Security.Rootless}}' 2>/dev/null)" = true ] ||
    docker info --format '{{.SecurityOptions}}' 2>/dev/null | grep -q rootless; then
    usuario=0:0
  fi
  local opcoes=(--rm "${SEM_REGISTRO[@]}" --user "$usuario" -e RCLONE_CONFIG=/dev/null)
  [ -z "$rede" ] || opcoes+=(--network "container:$rede")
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
# backend guarda os arquivos de transferencia e as skills, e para com erro (2)
# se o endereco e a chave de algum deles nao combinam. Define um remoto do
# rclone com o nome de cada loja e preenche LOJA_BUCKET[nome], LOJA_ENDPOINT[nome]
# e LOJAS_FORA, com as lojas que nao estao no RustFS da pilha.
lojas() {
  local json=$1 nome prefixo bucket
  conferir_arquivos "$json" ||
    falha 2 "o endereco e a chave dos arquivos nao combinam na receita (veja acima); nada foi mexido"
  declare -gA LOJA_BUCKET=() LOJA_ENDPOINT=()
  LOJAS_FORA=()
  # MEP-395 Lote 3: o nome novo vale primeiro; vazio, cai para o gemeo legado.
  ambiente() {
    local v
    v=$(jq -r --arg k "$1" '.services.backend.environment[$k] // ""' <<<"$json")
    if [ -z "$v" ]; then
      case $1 in
        MEXERICA_FILE_TRANSFER_S3_*) v=$(jq -r --arg k "NUPHOS_FILE_TRANSFER_S3_${1#MEXERICA_FILE_TRANSFER_S3_}" '.services.backend.environment[$k] // ""' <<<"$json") ;;
        MEXERICA_SKILLS_S3_*) v=$(jq -r --arg k "ATLAS_SKILLS_S3_${1#MEXERICA_SKILLS_S3_}" '.services.backend.environment[$k] // ""' <<<"$json") ;;
      esac
    fi
    printf '%s' "$v"
  }
  for nome in transferencias skills; do
    case $nome in
      transferencias) prefixo=MEXERICA_FILE_TRANSFER_S3 bucket=MEXERICA_FILE_TRANSFER_S3_BUCKET ;;
      skills) prefixo=MEXERICA_SKILLS_S3 bucket=MEXERICA_SKILLS_BUCKET ;;
    esac
    LOJA_BUCKET[$nome]=$(ambiente "$bucket")
    LOJA_ENDPOINT[$nome]=$(ambiente "${prefixo}_ENDPOINT")
    [ -n "${LOJA_BUCKET[$nome]}" ] && [ -n "${LOJA_ENDPOINT[$nome]}" ] || return 1
    remoto_s3 "$nome" "${LOJA_ENDPOINT[$nome]}" "$(ambiente "${prefixo}_REGION" | sed 's/^$/us-east-1/')" \
      "$(ambiente "${prefixo}_ACCESS_KEY_ID")" "$(ambiente "${prefixo}_SECRET_ACCESS_KEY")"
    [ "${LOJA_ENDPOINT[$nome]}" = http://rustfs:9000 ] || LOJAS_FORA+=("$nome")
  done
}
