#!/usr/bin/env bash
# Ensaio de ponta a ponta do backup.sh e do restaurar.sh com os arquivos dos
# bots (MEXERICA_BOT_STORAGE) e dos Documentos do Cofre (MEXERICA_VAULT_FILES_DIR),
# numa pilha falsa e descartavel: mongo de verdade,
# rustfs e backend trocados por conteineres parados, e um RustFS local no papel
# do bucket de destino. Nada sai desta maquina e nada da pilha real e tocado.
# Precisa de docker (ou podman com docker compose), age, jq e curl.
#
#   bash deploy/mexerica/backup/testes/arquivos-dos-bots.test.sh
set -euo pipefail

AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
for programa in docker age age-keygen jq curl flock; do
  command -v "$programa" >/dev/null || { echo "pulado: falta $programa"; exit 0; }
done

IMAGEM_MONGO=${IMAGEM_MONGO:-docker.io/library/mongo:8.0.32}
IMAGEM_RUSTFS=${IMAGEM_RUSTFS:-docker.io/rustfs/rustfs:1.0.0}
IMAGEM_PARADA=${IMAGEM_PARADA:-docker.io/library/busybox:1.37}
ID=mbteste$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')
T=$(mktemp -d)
DESTINO=$ID-destino
CHAVE_S3=teste$ID
SEGREDO_S3=segredo-$ID-$RANDOM$RANDOM
falhas=0

limpar() {
  (cd "$T/pilha" 2>/dev/null && docker compose --env-file .env down -v --remove-orphans >/dev/null 2>&1) || true
  docker volume rm -f "${ID}_bot-storage" "${ID}_vault-files" >/dev/null 2>&1 || true
  docker rm -f "$DESTINO" >/dev/null 2>&1 || true
  chmod -R u+rwX "$T" 2>/dev/null || true
  rm -rf "$T"
}
trap limpar EXIT

ok() { echo "ok   - $1"; }
erro() {
  echo "FAIL - $1"
  falhas=$((falhas + 1))
}

# O Podman devolve o nome completo da imagem, e a receita traz o curto.
normal=$(
  # shellcheck source=SCRIPTDIR/../lib.sh
  . "$AQUI/lib.sh"
  for i in docker.io/library/mongo:8.0.32 mongo:8.0.32 index.docker.io/library/mongo:8.0.32 \
    docker.io/rustfs/rustfs:1.0.0 rustfs/rustfs:1.0.0 ghcr.io/library/x:1; do imagem_normal "$i"; echo; done | tr '\n' ' '
)
if [ "$normal" = "mongo:8.0.32 mongo:8.0.32 mongo:8.0.32 rustfs/rustfs:1.0.0 rustfs/rustfs:1.0.0 ghcr.io/library/x:1 " ]; then
  ok "imagem com e sem docker.io/library conta como a mesma"
else
  erro "imagem_normal: $normal"
fi

mkdir -p "$T/pilha" "$T/home"
cat >"$T/pilha/docker-compose.yml" <<YML
name: $ID
services:
  mongo:
    image: $IMAGEM_MONGO
    environment:
      GLIBC_TUNABLES: glibc.pthread.rseq=1
    volumes: [mongo-data:/data/db, mongo-config:/data/configdb]
  rustfs:
    image: $IMAGEM_RUSTFS
    entrypoint: ['sleep', '1d']
    environment:
      RUSTFS_ACCESS_KEY: \${S3_ACCESS_KEY}
      RUSTFS_SECRET_KEY: \${S3_SECRET_KEY}
    volumes: [rustfs-data:/data]
volumes:
  mongo-data:
  mongo-config:
  rustfs-data:
YML
# Como na producao, o backend e o volume dos bots vem do override.
cat >"$T/pilha/docker-compose.override.yml" <<YML
services:
  backend:
    image: $IMAGEM_PARADA
    command: ['sleep', '1d']
    environment:
      MEXERICA_BOT_STORAGE_DIR: /data/bot-storage
      MEXERICA_VAULT_FILES_DIR: /data/vault-files
      MEXERICA_FILE_TRANSFER_S3_BUCKET: nuphos-file-transfers
      MEXERICA_FILE_TRANSFER_S3_ENDPOINT: http://rustfs:9000
      MEXERICA_FILE_TRANSFER_S3_ACCESS_KEY_ID: \${S3_ACCESS_KEY}
      MEXERICA_FILE_TRANSFER_S3_SECRET_ACCESS_KEY: \${S3_SECRET_KEY}
      MEXERICA_SKILLS_BUCKET: nuphos-skills
      MEXERICA_SKILLS_S3_ENDPOINT: http://rustfs:9000
      MEXERICA_SKILLS_S3_ACCESS_KEY_ID: \${S3_ACCESS_KEY}
      MEXERICA_SKILLS_S3_SECRET_ACCESS_KEY: \${S3_SECRET_KEY}
    volumes: [bot-storage:/data/bot-storage, vault-files:/data/vault-files]
volumes:
  bot-storage:
    name: ${ID}_bot-storage
  vault-files:
    name: ${ID}_vault-files
YML
printf 'S3_ACCESS_KEY=pilha%s\nS3_SECRET_KEY=pilha-segredo-%s\nARQUIVOS_S3_BALDE_TRANSF=nome-do-bucket\n' "$ID" "$RANDOM$RANDOM" >"$T/pilha/.env"
chmod 600 "$T/pilha/.env"

# Bucket de destino: um RustFS so para o teste, ouvindo so nesta maquina.
docker run -d --name "$DESTINO" -p 127.0.0.1::9000 -e RUSTFS_ACCESS_KEY="$CHAVE_S3" -e RUSTFS_SECRET_KEY="$SEGREDO_S3" \
  "$IMAGEM_RUSTFS" >/dev/null
PORTA=$(docker port "$DESTINO" 9000/tcp | head -n1 | sed 's/.*://')
for _ in $(seq 60); do
  curl -sf -o /dev/null -u "$CHAVE_S3:$SEGREDO_S3" --aws-sigv4 aws:amz:us-east-1:s3 -X PUT "http://127.0.0.1:$PORTA/backups" && break
  sleep 1
done

age-keygen -o "$T/chave.txt" 2>/dev/null
PUBLICA=$(age-keygen -y "$T/chave.txt")
mkdir -p "$T/home/.config/mexerica-backup"
cat >"$T/home/.config/mexerica-backup/backup.conf" <<CONF
PILHA_DIR=$T/pilha
TUNEL_DIR=
DESTINO_ENDPOINT=http://127.0.0.1:$PORTA
DESTINO_REGIAO=us-east-1
DESTINO_BUCKET=backups
DESTINO_PREFIXO=servidor/
DESTINO_CHAVE_ID=$CHAVE_S3
DESTINO_CHAVE_SECRETA=$SEGREDO_S3
CHAVE_PUBLICA=$PUBLICA
MANTER=14
PAUSAR_ARQUIVOS=1
CONF
chmod 600 "$T/home/.config/mexerica-backup/backup.conf"
# Toda chamada "docker run" dos scripts passa por este registro, para conferir
# que nenhuma deixa a saida (banco e arquivos) ir para o registro do conteiner.
mkdir -p "$T/bin"
cat >"$T/bin/docker" <<SHIM
#!/usr/bin/env bash
[ "\${1:-}" != run ] || { printf '%s' "\$*" | tr '\\n' ' '; echo; } >>"$T/docker-run.txt"
if [ -f "$T/limitar-previa" ] && [ "\${1:-}" = run ]; then
  args=("\$@")
  for i in "\${!args[@]}"; do
    case \${args[i]} in
      /tmp:*) args[i]="/tmp:rw,size=1,nr_inodes=1"; : >"$T/previa-limitada" ;;
    esac
  done
  set -- "\${args[@]}"
fi
if [ -f "$T/trocar-copia" ] && [ "\${1:-}" = compose ] && [[ " \$* " == *" create mongo rustfs "* ]]; then
  printf alterado >>"$T/home/.cache/mexerica-backup/restauracao/conteudo/arquivos-cofre/arquivos.tar.gz"
fi
exec $(command -v docker) "\$@"
SHIM
chmod +x "$T/bin/docker"
rodar() { env -u ARQUIVOS_S3_ENDPOINT -u ARQUIVOS_S3_CHAVE_ID -u ARQUIVOS_S3_CHAVE_SECRETA -u XDG_CONFIG_HOME -u XDG_CACHE_HOME -u XDG_STATE_HOME PATH="$T/bin:$PATH" HOME="$T/home" "$@"; }
dc() { (cd "$T/pilha" && docker compose --env-file .env "$@") </dev/null; }

dc up -d --wait --wait-timeout 180 >/dev/null 2>&1
for _ in $(seq 60); do dc exec -T mongo mongosh --quiet --eval 'db.hello().ok' >/dev/null 2>&1 && break; sleep 1; done
dc exec -T mongo mongosh --quiet nuphos --eval 'db.conversas.insertMany([{a: 1}, {a: 2}, {a: 3}])' >/dev/null
docker run --rm -v "${ID}_rustfs-data:/d" "$IMAGEM_PARADA" sh -c '
  mkdir -p /d/nuphos-journal && echo diario >/d/nuphos-journal/obj
  dd if=/dev/zero of=/d/nuphos-journal/grande bs=1048576 count=40 2>/dev/null
  printf arquivo >"/d/nuphos-journal/$(printf "a\\\\b\\nc\\rd")"
  chown 1000:1000 /d/nuphos-journal/obj && chmod 640 /d/nuphos-journal/obj'
somas_rustfs() {
  docker run --rm -v "${ID}_rustfs-data:/d:ro" "$IMAGEM_PARADA" sh -c \
    'cd /d && sha256sum nuphos-journal/obj nuphos-journal/grande && stat -c "%u:%g %a %n" nuphos-journal/obj'
}
ANTES_RUSTFS=$(somas_rustfs)
docker run --rm -v "${ID}_bot-storage:/d" "$IMAGEM_PARADA" sh -c '
  mkdir -p /d/mexerica/v1/time/bot/espaco/pasta
  printf "arquivo do bot" >/d/mexerica/v1/time/bot/espaco/pasta/um
  head -c 300000 /dev/urandom >/d/mexerica/v1/time/bot/espaco/pasta/dois
  printf meio >/d/mexerica/v1/time/bot/espaco/pasta/.tres.partial
  chown -R 1000:1000 /d/mexerica && chmod 600 /d/mexerica/v1/time/bot/espaco/pasta/um'
somas_bots() {
  docker run --rm -v "${ID}_bot-storage:/d:ro" "$IMAGEM_PARADA" sh -c \
    'cd /d && find . -type f ! -name ".*.partial" | sort | xargs sha256sum; stat -c "%u:%g %a %n" mexerica/v1/time/bot/espaco/pasta/um'
}
ANTES=$(somas_bots)
# Os arquivos do Cofre ja vem cifrados do aparelho: para o backup sao bytes quaisquer.
docker run --rm -v "${ID}_vault-files:/d" "$IMAGEM_PARADA" sh -c '
  mkdir -p /d/mexerica/v1/vault/files/aaaa/ /d/mexerica/v1/vault/files/bbbb
  head -c 200000 /dev/urandom >/d/mexerica/v1/vault/files/aaaa/sealed
  head -c 1000 /dev/urandom >/d/mexerica/v1/vault/files/bbbb/sealed
  printf meio >/d/mexerica/v1/vault/files/bbbb/.sealed.partial
  chown -R 1000:1000 /d && chmod 700 /d/mexerica && chmod 600 /d/mexerica/v1/vault/files/aaaa/sealed'
somas_cofre() {
  docker run --rm -v "${ID}_vault-files:/d:ro" "$IMAGEM_PARADA" sh -c \
    'cd /d && find . -type f ! -name ".*.partial" | sort | xargs sha256sum; stat -c "%u:%g %a %n" . mexerica mexerica/v1/vault/files/aaaa/sealed'
}
ANTES_COFRE=$(somas_cofre)

# 1. Backup: envia e para no codigo 9 (chave ainda nao confirmada).
codigo=0
rodar "$AQUI/backup.sh" >"$T/backup.log" 2>&1 || codigo=$?
if [ "$codigo" = 9 ] && grep -q 'arquivos dos bots: 2 arquivos' "$T/backup.log" &&
  grep -q 'arquivos do Cofre: 2 arquivos' "$T/backup.log"; then
  ok "backup inclui os 2 arquivos prontos dos bots e os 2 do Cofre, e deixa de fora os .partial"
else
  erro "backup (codigo $codigo)"
  sed 's/^/       /' "$T/backup.log"
fi
SOMA=$(sed -n 's/.*sha256 \([0-9a-f]\{64\}\),.*/\1/p' "$T/backup.log" | tail -n1)
OBJETO=$(sed -n 's/.*enviado e conferido: //p' "$T/backup.log" | tail -n1)
curl -sf -u "$CHAVE_S3:$SEGREDO_S3" --aws-sigv4 aws:amz:us-east-1:s3 \
  "http://127.0.0.1:$PORTA/backups/$OBJETO" -o "$T/com-arquivos.age"

# 2. Perde tudo, como numa maquina limpa: pilha, volumes, .env e override.
dc down -v >/dev/null 2>&1
rm -f "$T/pilha/.env" "$T/pilha/docker-compose.override.yml"
docker volume rm -f "${ID}_bot-storage" "${ID}_vault-files" >/dev/null 2>&1 || true
if docker volume inspect "${ID}_bot-storage" >/dev/null 2>&1 || docker volume inspect "${ID}_vault-files" >/dev/null 2>&1; then
  erro "os volumes dos bots e do Cofre nao foram apagados"
else ok "volumes apagados antes da restauracao"; fi

# 3. Restauracao do zero, em modo ensaio.
codigo=0
echo APAGAR | rodar "$AQUI/restaurar.sh" --chave "$T/chave.txt" --ultimo --sha256 "${SOMA:-0}" --ensaio >"$T/restaurar.log" 2>&1 || codigo=$?
if [ "$codigo" = 0 ] && grep -q 'arquivos dos bots gravados e conferidos: 2' "$T/restaurar.log" &&
  grep -q 'arquivos do Cofre gravados e conferidos: 2' "$T/restaurar.log"; then
  ok "restauracao grava e confere os arquivos dos bots e do Cofre"
else
  erro "restauracao (codigo $codigo)"
  sed 's/^/       /' "$T/restaurar.log"
fi
DEPOIS=$(somas_bots 2>/dev/null || true)
if [ -n "$DEPOIS" ] && [ "$ANTES" = "$DEPOIS" ]; then
  ok "arquivos dos bots voltam com o mesmo conteudo, dono e permissao"
else
  erro "arquivos dos bots diferentes depois da restauracao"
  diff <(echo "$ANTES") <(echo "$DEPOIS") | sed 's/^/       /' || true
fi
DEPOIS_COFRE=$(somas_cofre 2>/dev/null || true)
if [ -n "$DEPOIS_COFRE" ] && [ "$ANTES_COFRE" = "$DEPOIS_COFRE" ]; then
  ok "arquivos do Cofre voltam com o mesmo sha256, dono (1000:1000) e permissao, a pasta de cima inclusive"
else
  erro "arquivos do Cofre diferentes depois da restauracao"
  diff <(echo "$ANTES_COFRE") <(echo "$DEPOIS_COFRE") | sed 's/^/       /' || true
fi
if [ "$(docker volume inspect -f '{{index .Labels "com.docker.compose.volume"}}' "${ID}_vault-files" 2>/dev/null)" = vault-files ]; then
  ok "o volume do Cofre nasce com a chave do compose"
else
  erro "rotulo do volume do Cofre"
fi
if docker run --rm -v "${ID}_bot-storage:/d:ro" -v "${ID}_vault-files:/c:ro" "$IMAGEM_PARADA" sh -c 'find /d /c -name "*.partial" | grep -q .'; then
  erro "o .partial voltou na restauracao"
else
  ok "o envio pela metade (.partial) nao volta"
fi
if [ "$(dc exec -T mongo mongosh --quiet nuphos --eval 'print(db.conversas.countDocuments({}))' 2>/dev/null)" = 3 ]; then
  ok "banco volta com a mesma contagem"
else
  erro "contagem do banco"
fi
if grep -qx 'ARQUIVOS_S3_BALDE_TRANSF=nome-do-bucket' "$T/pilha/.env" 2>/dev/null; then
  ok "o ensaio mantem o nome dos buckets (ARQUIVOS_S3_BALDE_*) no .env"
else
  erro "o ensaio tirou o nome dos buckets do .env"
fi
if [ "$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "${ID}_bot-storage" 2>/dev/null)" = "$ID" ]; then
  ok "o volume dos bots nasce com o rotulo do projeto do compose"
else
  erro "rotulo do volume dos bots"
fi

# 4. Cada volume recusa inventario invalido antes de alterar a pilha, mesmo
# com as somas externas corretas. O APAGAR ja esta na entrada para provar isso.
restaurar_local() {
  printf 'APAGAR\n' | rodar "$AQUI/restaurar.sh" --chave "$T/chave.txt" --arquivo "$1" --sha256 "$2" --ensaio
}
age -d -i "$T/chave.txt" -o "$T/original.tar" "$T/com-arquivos.age"
rodando=$(dc ps -q | sort)
env_antes=$(sha256sum "$T/pilha/.env")
codigo=0
printf 'APAGAR\n' | rodar env ARQUIVOS_S3_ENDPOINT=nao-usar "$AQUI/restaurar.sh" \
  --chave "$T/chave.txt" --arquivo "$T/com-arquivos.age" --sha256 "$SOMA" --ensaio >"$T/herdada.log" 2>&1 || codigo=$?
if [ "$codigo" = 2 ] && grep -q 'este shell exporta ARQUIVOS_S3_ENDPOINT' "$T/herdada.log" &&
  ! grep -Eq 'passo [1-8]/8|digite APAGAR' "$T/herdada.log"; then
  ok "ensaio recusa variavel externa herdada antes de pedir APAGAR"
else
  erro "ensaio nao recusou variavel externa herdada (codigo $codigo)"
  exit 1
fi
: >"$T/limitar-previa"
codigo=0
restaurar_local "$T/com-arquivos.age" "$SOMA" >"$T/sem-espaco.log" 2>&1 || codigo=$?
rm "$T/limitar-previa"
if [ "$codigo" = 4 ] && [ -f "$T/previa-limitada" ] &&
  grep -qi 'no space left on device' "$T/sem-espaco.log" &&
  ! grep -Eq 'passo [1-8]/8|digite APAGAR' "$T/sem-espaco.log" &&
  [ "$(dc ps -q | sort)" = "$rodando" ] && [ "$(sha256sum "$T/pilha/.env")" = "$env_antes" ] &&
  [ "$(somas_rustfs)" = "$ANTES_RUSTFS" ] && [ "$(somas_bots)" = "$ANTES" ] && [ "$(somas_cofre)" = "$ANTES_COFRE" ]; then
  ok "falta de espaco no temporario limitado recusa sem alterar a pilha"
else
  erro "previa nao recusou com o temporario sem espaco (codigo $codigo)"
  exit 1
fi
for pasta in arquivos arquivos-bots arquivos-cofre; do
  for defeito in ausente vazio truncado corrompido soma-errada faltando sobrando duplicado; do
    mkdir "$T/pacote"
    tar -C "$T/pacote" -xf "$T/original.tar"
    lista="$T/pacote/$pasta/arquivos.sha256"
    case $defeito in
      ausente) rm "$lista" ;;
      vazio) : >"$lista" ;;
      truncado) truncate -s -1 "$lista" ;;
      corrompido) sed -i '1s/^./z/' "$lista" ;;
      soma-errada) sed -i '1s/^.\{64\}/0000000000000000000000000000000000000000000000000000000000000000/' "$lista" ;;
      faltando) sed -i '$d' "$lista" ;;
      sobrando) printf '%064d  ./ausente\n' 0 >>"$lista" ;;
      duplicado) linha=$(head -n 1 "$lista"); printf '%s\n' "$linha" >>"$lista" ;;
    esac
    rm "$T/pacote/SOMAS.sha256"
    (cd "$T/pacote" && find . -type f -print0 | sort -z | xargs -0 sha256sum) >"$T/somas"
    mv "$T/somas" "$T/pacote/SOMAS.sha256"
    tar -C "$T/pacote" -cf - . | age -r "$PUBLICA" -o "$T/invalido.age"
    rm -rf "$T/pacote"
    soma_invalida=$(sha256sum "$T/invalido.age" | cut -d' ' -f1)
    codigo=0
    restaurar_local "$T/invalido.age" "$soma_invalida" >"$T/invalido.log" 2>&1 || codigo=$?
    if [ "$codigo" = 4 ] && ! grep -Eq 'passo [1-8]/8|digite APAGAR' "$T/invalido.log"; then
      ok "recusa $pasta/$defeito antes de pedir APAGAR"
    else
      erro "recusa tardia ou ausente de $pasta/$defeito (codigo $codigo)"
      tail -n 25 "$T/invalido.log"
      exit 1
    fi
    rm "$T/invalido.age"
  done
done
if [ "$(dc ps -q | sort)" = "$rodando" ] && [ "$(sha256sum "$T/pilha/.env")" = "$env_antes" ] &&
  [ "$(somas_rustfs)" = "$ANTES_RUSTFS" ] && [ "$(somas_bots)" = "$ANTES" ] && [ "$(somas_cofre)" = "$ANTES_COFRE" ]; then
  ok "recusas deixam os servicos, a configuracao e os tres volumes intactos"
else
  erro "uma recusa alterou a pilha"
fi

: >"$T/trocar-copia"
codigo=0
restaurar_local "$T/com-arquivos.age" "$SOMA" >"$T/troca.log" 2>&1 || codigo=$?
rm "$T/trocar-copia"
if [ "$codigo" = 7 ] && grep -q 'as copias dos volumes mudaram depois da conferencia' "$T/troca.log" &&
  ! grep -q 'passo 4/8' "$T/troca.log" &&
  [ "$(somas_rustfs)" = "$ANTES_RUSTFS" ] && [ "$(somas_bots)" = "$ANTES" ] && [ "$(somas_cofre)" = "$ANTES_COFRE" ]; then
  ok "mudanca depois da previa e recusada antes de limpar qualquer volume"
else
  erro "mudanca depois da previa nao foi recusada a tempo (codigo $codigo)"
  tail -n 25 "$T/troca.log"
  exit 1
fi
restaurar_local "$T/com-arquivos.age" "$SOMA" >"$T/repetir.log" 2>&1

# 5. Backup real de volumes sem arquivos, com uma pasta vazia e metadados.
dc up -d --wait --wait-timeout 180 >/dev/null 2>&1
for volume in rustfs-data bot-storage vault-files; do
  docker run --rm -v "${ID}_$volume:/d" "$IMAGEM_PARADA" sh -ec '
    find /d -mindepth 1 -delete
    mkdir /d/vazia
    chown 1000:1000 /d /d/vazia
    chmod 750 /d
    chmod 710 /d/vazia'
done
dc exec -T mongo mongosh --quiet nuphos --eval 'db.conversas.insertOne({a: 4})' >/dev/null
codigo=0
rodar "$AQUI/backup.sh" >"$T/vazio.log" 2>&1 || codigo=$?
if [ "$codigo" != 9 ] || [ "$(grep -c ': 0 arquivos,' "$T/vazio.log")" != 3 ]; then
  erro "backup dos tres volumes vazios (codigo $codigo)"
  tail -n 25 "$T/vazio.log"
  exit 1
fi
ok "backup real registra os tres manifestos vazios"
SOMA_VAZIA=$(sed -n 's/.*sha256 \([0-9a-f]\{64\}\),.*/\1/p' "$T/vazio.log" | tail -n1)
OBJETO_VAZIO=$(sed -n 's/.*enviado e conferido: //p' "$T/vazio.log" | tail -n1)
curl -sf -u "$CHAVE_S3:$SEGREDO_S3" --aws-sigv4 aws:amz:us-east-1:s3 \
  "http://127.0.0.1:$PORTA/backups/$OBJETO_VAZIO" -o "$T/sem-arquivos.age"
if ! restaurar_local "$T/com-arquivos.age" "$SOMA" >"$T/antes-vazio.log" 2>&1; then
  erro "nao consegui repor o estado com arquivos"
  tail -n 25 "$T/antes-vazio.log"
  exit 1
fi
if ! restaurar_local "$T/sem-arquivos.age" "$SOMA_VAZIA" >"$T/restaurar-vazio.log" 2>&1; then
  erro "nao consegui restaurar os volumes vazios"
  tail -n 25 "$T/restaurar-vazio.log"
  exit 1
fi
for volume in rustfs-data bot-storage vault-files; do
  if docker run --rm -v "${ID}_$volume:/d:ro" "$IMAGEM_PARADA" sh -ec '
    [ "$(find /d -mindepth 1)" = /d/vazia ]
    [ "$(stat -c "%u:%g:%a" /d)" = 1000:1000:750 ]
    [ "$(stat -c "%u:%g:%a" /d/vazia)" = 1000:1000:710 ]'; then
    ok "$volume fica sem arquivos, com dono e permissao da raiz e da pasta vazia"
  else
    erro "inventario ou metadados incorretos em $volume"
  fi
done
if [ "$(dc exec -T mongo mongosh --quiet nuphos --eval 'print(db.conversas.countDocuments({}))')" = 4 ]; then
  ok "restauracao dos volumes vazios tambem restaura o banco"
else
  erro "contagem do banco com volumes vazios"
fi
if restaurar_local "$T/com-arquivos.age" "$SOMA" >"$T/volta.log" 2>&1 &&
  [ "$(somas_rustfs)" = "$ANTES_RUSTFS" ] && [ "$(somas_bots)" = "$ANTES" ] && [ "$(somas_cofre)" = "$ANTES_COFRE" ] &&
  [ "$(dc exec -T mongo mongosh --quiet nuphos --eval 'print(db.conversas.countDocuments({}))')" = 3 ]; then
  ok "volta pelo backup anterior recupera os tres volumes, metadados e banco"
else
  erro "volta pelo backup anterior"
  tail -n 25 "$T/volta.log"
fi

# 6. Um link no volume dos bots faria a restauracao recusar o pacote inteiro:
# o backup tem de falhar ja no dia dele, sem enviar nada.
dc up -d --wait --wait-timeout 180 >/dev/null 2>&1
docker run --rm -v "${ID}_bot-storage:/d" "$IMAGEM_PARADA" ln -s /etc/passwd /d/mexerica/v1/time/bot/espaco/pasta/link
antes=$(curl -sf -u "$CHAVE_S3:$SEGREDO_S3" --aws-sigv4 aws:amz:us-east-1:s3 "http://127.0.0.1:$PORTA/backups?list-type=2" | grep -o '<Key>' | wc -l)
codigo=0
rodar "$AQUI/backup.sh" >"$T/backup-link.log" 2>&1 || codigo=$?
depois=$(curl -sf -u "$CHAVE_S3:$SEGREDO_S3" --aws-sigv4 aws:amz:us-east-1:s3 "http://127.0.0.1:$PORTA/backups?list-type=2" | grep -o '<Key>' | wc -l)
if [ "$codigo" = 4 ] && grep -q 'arquivos dos bots.*tem link ou arquivo especial' "$T/backup-link.log" && [ "$antes" = "$depois" ]; then
  ok "backup com link no volume dos bots falha no dia (codigo 4) e nao envia nada"
else
  erro "backup com link no volume dos bots (codigo $codigo, objetos $antes -> $depois)"
  sed 's/^/       /' "$T/backup-link.log"
fi

if [ -s "$T/docker-run.txt" ] && ! grep -v -- '--log-driver none' "$T/docker-run.txt" | grep -q .; then
  ok "todo docker run dos scripts sai sem registro do conteiner ($(wc -l <"$T/docker-run.txt") chamadas)"
else
  erro "docker run sem --log-driver none"
  grep -v -- '--log-driver none' "$T/docker-run.txt" 2>/dev/null | cut -c1-160 | sed 's/^/       /'
fi

[ "$falhas" = 0 ] || { echo "$falhas falha(s)"; exit 1; }
echo "tudo ok"
