#!/usr/bin/env bash
# Runs on the disposable build machine that publicar-no-boat.sh creates. It never
# runs on a developer machine or in GitHub Actions.
#
#   montar-imagem.sh montar <imagem> <commit> <arvore-openab> <versao> <com-versao:0|1> <plataformas> <variantes...>
#
# Reads GHCR_USER from the environment and the registry token from ./ghcr-token,
# which it deletes right after the login. Writes one JSON line per published tag
# to ./resultado.jsonl.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

BUILDKIT_IMAGE='moby/buildkit:v0.35.1@sha256:baf6138eb8c37644800c7c913fba051e840ebb9ba13eaf92d92ef9a1712d0b4c'
BINFMT_IMAGE='tonistiigi/binfmt:qemu-v10.2.3@sha256:400a4873b838d1b89194d982c45e5fb3cda4593fbfd7e08a02e76b03b21166f0'
NODE24_IMAGE='node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143'
NODE26_IMAGE='node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818'
BUN_IMAGE='oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18'
SOURCE_URL='https://github.com/guilherme-vasques-ltda/mexerica-power'

fail() {
  echo "erro: $*" >&2
  exit 1
}

export DOCKER_CONFIG="$PWD/docker-config"
mkdir -p "$DOCKER_CONFIG"
if docker info >/dev/null 2>&1; then
  DOCKER=(docker)
elif sudo -n docker info >/dev/null 2>&1; then
  DOCKER=(sudo -n --preserve-env=DOCKER_CONFIG docker)
else
  fail 'o Docker desta máquina não responde'
fi
dk() { "${DOCKER[@]}" "$@"; }

[ -n "${GHCR_USER:-}" ] || fail 'GHCR_USER vazio'
[ -s ghcr-token ] || fail 'falta o arquivo ghcr-token'
for tool in curl jq; do command -v "$tool" >/dev/null || fail "falta o comando $tool"; done
# shellcheck source=registro.sh
. ./registro.sh
trap 'rm -f ghcr-token ghcr-curl ghcr-read-header manifest-headers; dk logout ghcr.io >/dev/null 2>&1 || true; rm -rf "$DOCKER_CONFIG"' EXIT
dk login ghcr.io -u "$GHCR_USER" --password-stdin <ghcr-token >/dev/null
printf 'user = "%s:%s"\n' "$GHCR_USER" "$(<ghcr-token)" >ghcr-curl
rm -f ghcr-token
: >resultado.jsonl

digest_of() {
  dk buildx imagetools inspect "$1" --format '{{json .Manifest}}' | jq -r .digest
}

# Fails unless the registry says the tag does not exist. Checked again right before
# each versioned push to keep the window against a concurrent publisher short.
require_absent() {
  local existing
  existing=$(manifest_digest ghcr-curl . "${1%:*}" "${1##*:}") || fail "não deu para confirmar que $1 não existe"
  [ -z "$existing" ] || fail "$1 já existe ($existing); uma versão publicada não muda"
}

record() {
  jq -cn --arg variante "$3" --arg tag "$1" --arg digest "$2" \
    '{variante: $variante, tag: $tag, digest: $digest}' >>resultado.jsonl
  echo "publicado: $1 -> $2"
}

variant_args() {
  case "$1" in
    claude-code | claude-code-whatsapp)
      LOGIN_COMMAND='node /opt/nuphos-runtime/claude-login.mjs --long-lived'
      AUTH_FILE='/home/node/.claude/settings.json#/env/ANTHROPIC_API_KEY:/home/node/.claude/.nuphos-oauth-token.json:/home/node/.claude/.credentials.json'
      LABEL='Claude Code'
      ;;
    codex)
      LOGIN_COMMAND='node /opt/nuphos-runtime/codex-login.mjs --install'
      AUTH_FILE='/home/node/.codex/auth.json'
      LABEL='Codex'
      ;;
    grok)
      LOGIN_COMMAND='node /opt/nuphos-runtime/grok-login.mjs'
      AUTH_FILE='/home/node/.grok/auth.json'
      LABEL='Grok Build'
      ;;
    antigravity)
      LOGIN_COMMAND='node /opt/nuphos-runtime/antigravity-login.mjs'
      AUTH_FILE=''
      LABEL='Antigravity'
      ;;
    opencode)
      LOGIN_COMMAND='node /opt/nuphos-runtime/opencode-login.mjs'
      AUTH_FILE='/home/node/.local/share/opencode/auth.json'
      LABEL='OpenCode'
      ;;
    hermes)
      LOGIN_COMMAND='node /opt/nuphos-runtime/hermes-login.mjs'
      AUTH_FILE='/home/node/.hermes/auth.json'
      LABEL='Hermes Agent'
      ;;
    dsh)
      LOGIN_COMMAND='node /opt/nuphos-runtime/dsh-login.mjs'
      AUTH_FILE='/home/node/.dsh/.credentials.yaml'
      LABEL='DeepSeek Harness'
      ;;
    *) fail "variante desconhecida: $1" ;;
  esac
}

# The device host (`nuphos agent`) each image carries: the desktop's local runtime bundle
# for that architecture, staged from this commit, plus its host for plain Node.
agent_bundle() {
  local base=$1 openab_tree=$2 platforms=$3 platform arch target cid
  local user
  user="$(id -u):$(id -g)"
  dk run --rm -u "$user" -e HOME=/tmp -e COREPACK_HOME=/tmp/corepack -e ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    -v "$PWD/src:/src" -w /src/apps/desktop "$NODE24_IMAGE" \
    corepack pnpm install --frozen-lockfile --ignore-scripts --reporter=silent
  dk run --rm -u "$user" -v "$PWD/src:/src" -w /src/apps/desktop "$BUN_IMAGE" \
    bun build electron/main/local-runtime/cli-host.ts --target=node --format=esm \
    --external @napi-rs/keyring --outfile /src/host.mjs
  rm -rf agent openab-bin && mkdir -p agent openab-bin
  for platform in ${platforms//,/ }; do
    arch=${platform#linux/}
    target=linux-$([ "$arch" = amd64 ] && echo x64 || echo "$arch")
    dk pull -q --platform "$platform" "$base" >/dev/null
    cid=$(dk create --platform "$platform" "$base" /openab)
    mkdir -p "openab-bin/$arch"
    dk cp "$cid:/usr/local/bin/openab" "openab-bin/$arch/openab"
    dk rm "$cid" >/dev/null
    rm -rf src/apps/desktop/build/local-runtime
    dk run --rm --platform "$platform" -u "$user" -e HOME=/tmp \
      -v "$PWD/src:/src" -v "$PWD/openab-bin:/openab-bin:ro" -w /src/apps/desktop "$NODE26_IMAGE" \
      node local-runtime/prepare.mjs --targets "$target" --openab "/openab-bin/$arch/openab" --require
    cp -a "src/apps/desktop/build/local-runtime/$target" "agent/linux-$arch"
    cp src/host.mjs "agent/linux-$arch/host.mjs"
    jq --arg commit "$openab_tree" '.openabCommit = $commit' "agent/linux-$arch/manifest.json" >agent/manifest.tmp
    mv agent/manifest.tmp "agent/linux-$arch/manifest.json"
    # Without NUPHOS_AGENT_HOME a host that loads exits 1 with this message.
    local out status=0
    out=$(dk run --rm --platform "$platform" -u "$user" -v "$PWD/agent:/agent:ro" "$NODE26_IMAGE" \
      node "/agent/linux-$arch/host.mjs" 2>&1) || status=$?
    if [ "$status" != 1 ] || ! grep -qF 'NUPHOS_AGENT_HOME is not set' <<<"$out"; then
      fail "o host do agente não carrega no Node em $platform (saída $status)"
    fi
  done
}

montar() {
  local image=$1 commit=$2 openab_tree=$3 version=$4 with_version=$5 platforms=$6
  shift 6
  local labels=(
    --label "org.opencontainers.image.source=$SOURCE_URL"
    --label "org.opencontainers.image.revision=$commit"
    --label "org.opencontainers.image.version=$version"
    --label 'org.opencontainers.image.licenses=Apache-2.0'
  )
  # GHCR links the package to the repository through the source annotation on the
  # index that a multi-platform push creates.
  local base_labels=("${labels[@]}" --annotation "index:org.opencontainers.image.source=$SOURCE_URL")
  if [[ "$platforms" == *,* ]]; then
    labels+=(--annotation "index:org.opencontainers.image.source=$SOURCE_URL")
  fi

  # Secrets were written under umask 077 above. The code and the agent bundle become
  # image files that the node user must read, so they are written with the usual 022.
  umask 022

  mkdir -p src && tar -xzf src.tar.gz -C src
  [ -d src/apps/runtime/image ] && [ -d src/apps/runtime/openab ] && [ -d src/brand ] || fail 'pacote do código incompleto'

  # The OpenAB base is always published for both architectures, so a later build
  # for either one can reuse it.
  local base_platforms=linux/amd64,linux/arm64
  if [ "$(uname -m)" != aarch64 ]; then
    dk run --privileged --rm "$BINFMT_IMAGE" --install arm64 >/dev/null
  fi
  dk buildx rm mexerica >/dev/null 2>&1 || true
  dk buildx create --name mexerica --driver docker-container \
    --driver-opt "image=$BUILDKIT_IMAGE" --use --bootstrap >/dev/null

  # Rebuilt only when the registry answers 404 or the published index lacks an
  # architecture; a failed read stops the run instead of replacing the tag.
  local base="$image:openab-${openab_tree:0:12}" base_digest index
  base_digest=$(manifest_digest ghcr-curl . "${base%:*}" "${base##*:}") || fail "não deu para consultar $base"
  local archs=''
  if [ -n "$base_digest" ]; then
    index=$(dk buildx imagetools inspect --raw "${base%:*}@$base_digest") || fail "não deu para ler o índice de $base"
    archs=$(index_platforms <<<"$index") ||
      fail "o índice de $base não é legível ou tem plataforma indeterminada; confira à mão antes de refazer a base"
  fi
  if [[ " $archs " == *" linux/amd64 "* && " $archs " == *" linux/arm64 "* ]]; then
    echo "base do openab já publicada: $base"
  else
    dk buildx build --platform "$base_platforms" --push -t "$base" "${base_labels[@]}" \
      --provenance=false src/apps/runtime/openab
  fi
  base_digest=$(digest_of "$base")
  [[ "$base_digest" == sha256:* ]] || fail "sem digest para $base"
  base="$base@$base_digest"
  echo "base do openab fixada: $base"

  agent_bundle "$base" "$openab_tree" "$platforms"
  local agent_version
  agent_version=$(sed -n 's/^version = "\(.*\)"$/\1/p' src/apps/cli/Cargo.toml | head -n 1)
  [[ "$agent_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "versão da CLI ilegível: $agent_version"

  local variant tag digest
  for variant in "$@"; do
    variant_args "$variant"
    # The build pushes only the commit tag. The version tag is added afterwards, right
    # after confirming it does not exist, so a published version is never rebuilt
    # in place.
    local commit_tag="$image:commit-$commit-$variant"
    dk buildx build --platform "$platforms" --push -t "$commit_tag" "${labels[@]}" \
      --build-arg "BASE_IMAGE=$base" \
      --build-arg QEMU_CPU=cortex-a72 \
      --build-arg "OPENAB_BUILD_SHA=${openab_tree:0:12}" \
      --build-arg "RUNTIME_PROVIDER=$variant" \
      --build-arg "RUNTIME_LOGIN_COMMAND=$LOGIN_COMMAND" \
      --build-arg "RUNTIME_AUTH_FILE=$AUTH_FILE" \
      --build-arg "RUNTIME_LABEL=$LABEL" \
      --build-arg "RUNTIME_VERSION=$version" \
      --build-arg "NUPHOS_AGENT_VERSION=$agent_version" \
      --build-context "nuphos-agent=$PWD/agent" \
      --provenance=mode=max --sbom=true \
      --metadata-file "meta-$variant.json" \
      src/apps/runtime/image
    digest=$(jq -r '."containerimage.digest"' "meta-$variant.json")
    [[ "$digest" == sha256:* ]] || fail "sem digest para $variant"
    [ "$(digest_of "$commit_tag")" = "$digest" ] || fail "$commit_tag não aponta para $digest"
    record "$commit_tag" "$digest" "$variant"
    if [ "$with_version" = 1 ]; then
      tag="$image:$version-$variant"
      require_absent "$tag"
      dk buildx imagetools create -t "$tag" "$image@$digest" >/dev/null
      [ "$(digest_of "$tag")" = "$digest" ] ||
        fail "$tag não aponta para $digest; outra publicação gravou a mesma versão ao mesmo tempo"
      record "$tag" "$digest" "$variant"
      dk buildx imagetools create -t "$image:latest-$variant" "$image@$digest" >/dev/null
      [ "$(digest_of "$image:latest-$variant")" = "$digest" ] || fail "$image:latest-$variant não aponta para $digest"
      record "$image:latest-$variant" "$digest" "$variant"
    fi
  done
}


mode=${1:-}
[ $# -gt 0 ] && shift
case "$mode" in
  montar)
    [ $# -ge 7 ] || fail 'argumentos de montar incompletos'
    montar "$@"
    ;;
  *) fail "modo desconhecido: ${mode:-nenhum}" ;;
esac
