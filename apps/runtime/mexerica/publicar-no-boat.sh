#!/usr/bin/env bash
# Builds and publishes the Mexerica runtime image on a disposable Boat sandbox,
# outside GitHub Actions. See README.md in this folder.
#
#   publicar-no-boat.sh montar [--commit <rev>] [--com-versao]
#                              [--variantes "<v> ..."] [--plataformas <lista>] [--tamanho <tipo>]
#
# Needs BOAT_API_KEY and MEXERICA_GHCR_PUBLISH_TOKEN (GitHub classic token with
# write:packages only) in the environment, plus git, jq, curl and the boat CLI.
set -euo pipefail
umask 077

IMAGE=${MEXERICA_RUNTIME_IMAGE:-ghcr.io/guilherme-vasques-ltda/mexerica-runtime}
ALL_VARIANTS='claude-code codex grok antigravity opencode hermes dsh'
# Published only when --variantes names it: the runtime of bots woken by WhatsApp.
EXTRA_VARIANTS='claude-code-whatsapp'
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(git -C "$HERE" rev-parse --show-toplevel)

fail() {
  echo "erro: $*" >&2
  exit 1
}

mode=${1:-}
[ $# -gt 0 ] && shift
commit=origin/main
with_version=0
variants=$ALL_VARIANTS
platforms=linux/amd64,linux/arm64
size=large
while [ $# -gt 0 ]; do
  case "$1" in
    --commit) commit=${2:?}; shift 2 ;;
    --com-versao) with_version=1; shift ;;
    --variantes) variants=${2:?}; shift 2 ;;
    --plataformas) platforms=${2:?}; shift 2 ;;
    --tamanho) size=${2:?}; shift 2 ;;
    *) fail "opção desconhecida: $1" ;;
  esac
done

[[ "$IMAGE" =~ ^ghcr\.io/[a-z0-9-]+/[a-z0-9._-]+$ ]] || fail "imagem inválida: $IMAGE"
for variant in $variants; do
  [[ " $ALL_VARIANTS $EXTRA_VARIANTS " == *" $variant "* ]] || fail "variante desconhecida: $variant"
done
[[ "$platforms" =~ ^linux/(amd64|arm64)(,linux/(amd64|arm64))?$ ]] || fail "plataformas inválidas: $platforms"
[[ "$size" =~ ^(default|large|xlarge)$ ]] || fail "tamanho inválido: $size"
[ -n "${BOAT_API_KEY:-}" ] || fail 'defina BOAT_API_KEY'
[ -n "${MEXERICA_GHCR_PUBLISH_TOKEN:-}" ] || fail 'defina MEXERICA_GHCR_PUBLISH_TOKEN'
for tool in git jq curl boat; do command -v "$tool" >/dev/null || fail "falta o comando $tool"; done

# Everything that runs with the publish token comes from the reviewed main: this
# launcher and the registry helper must match it, and the builder is taken from the commit being published.
git -C "$REPO" fetch --quiet origin main
cmp -s "$0" <(git -C "$REPO" show origin/main:apps/runtime/mexerica/publicar-no-boat.sh) ||
  fail 'este publicar-no-boat.sh difere do da main do origin; rode o da main'
cmp -s "$HERE/registro.sh" <(git -C "$REPO" show origin/main:apps/runtime/mexerica/registro.sh) ||
  fail 'este registro.sh difere do da main do origin; rode o da main'

work=$(mktemp -d)
sandbox=
cleanup() {
  if [ -n "$sandbox" ]; then
    boat delete "$sandbox" --yes --json >/dev/null 2>&1 || echo "aviso: apague a máquina $sandbox à mão (boat delete $sandbox --yes)" >&2
  fi
  rm -rf "$work"
}
trap cleanup EXIT

# The token header goes through a file, never through the process arguments.
printf 'Authorization: Bearer %s\n' "$MEXERICA_GHCR_PUBLISH_TOKEN" >"$work/auth-header"
curl -fsS -D "$work/user-headers" -H @"$work/auth-header" https://api.github.com/user >"$work/user.json" ||
  fail 'o GitHub recusou MEXERICA_GHCR_PUBLISH_TOKEN'
ghcr_user=$(jq -r .login "$work/user.json")
scopes=$(tr -d '\r' <"$work/user-headers" | sed -n 's/^[Xx]-[Oo][Aa]uth-[Ss]copes: *//p' | tr -d ' ')
[[ ",$scopes," == *,write:packages,* ]] || fail "o token precisa de write:packages (tem: ${scopes:-nenhum})"
for scope in ${scopes//,/ }; do
  case "$scope" in
    write:packages | read:packages) ;;
    *) fail "o token tem permissão a mais ($scope); use um só com write:packages" ;;
  esac
done

# shellcheck source=registro.sh
. "$HERE/registro.sh"
registry_digest() {
  manifest_digest "$work/ghcr-curl" "$work" "$1" "$2" || fail "não deu para confirmar o estado de $1:$2 no registro"
}
printf '%s' "$MEXERICA_GHCR_PUBLISH_TOKEN" >"$work/ghcr-token-plain"
printf 'user = "%s:%s"\n' "$ghcr_user" "$MEXERICA_GHCR_PUBLISH_TOKEN" >"$work/ghcr-curl"


case "$mode" in
  montar)
    sha=$(git -C "$REPO" rev-parse --verify "$commit^{commit}")
    git -C "$REPO" merge-base --is-ancestor "$sha" origin/main ||
      fail "$sha não está na main do origin; só se publica o que já foi revisado"
    version=$(git -C "$REPO" show "$sha:apps/runtime/package.json" | jq -r .version)
    [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "versão inválida em apps/runtime/package.json: $version"
    openab_tree=$(git -C "$REPO" rev-parse "$sha:apps/runtime/openab")
    if [ "$with_version" = 1 ]; then
      for variant in $variants; do
        existing=$(registry_digest "$IMAGE" "$version-$variant")
        [ -z "$existing" ] ||
          fail "$IMAGE:$version-$variant já existe; uma versão publicada não muda"
      done
    fi
    git -C "$REPO" archive --format=tar.gz -o "$work/src.tar.gz" "$sha" \
      apps/runtime apps/desktop apps/backend/src apps/cli/Cargo.toml packages brand LICENSE NOTICE
    args=(montar "$IMAGE" "$sha" "$openab_tree" "$version" "$with_version" "$platforms")
    echo "montando $IMAGE $version (commit $sha) para $platforms: $variants"
    ;;
  *) fail 'use: publicar-no-boat.sh montar [opções]' ;;
esac

boat login --key-stdin --json <<<"$BOAT_API_KEY" >/dev/null
sandbox=$(boat new --type "$size" --no-snapshots --no-monitoring --no-env \
  --name "mexerica-runtime-$(date -u +%Y%m%d%H%M%S)" --json | jq -r 'select(.event == "ready") | .id' | tail -n 1)
[ -n "$sandbox" ] && [ "$sandbox" != null ] || fail 'o Boat não criou a máquina'
echo "máquina do Boat: $sandbox ($size)"
boat extend "$sandbox" --hours 4 --json >/dev/null

boat exec "$sandbox" --json -- mkdir -p job >/dev/null
git -C "$REPO" show "$sha:apps/runtime/mexerica/montar-imagem.sh" >"$work/montar-imagem.sh"
git -C "$REPO" show "$sha:apps/runtime/mexerica/registro.sh" >"$work/registro.sh"
cp "$work/ghcr-token-plain" "$work/ghcr-token"
boat scp "$work/montar-imagem.sh" "$sandbox:job/montar-imagem.sh" >/dev/null
boat scp "$work/registro.sh" "$sandbox:job/registro.sh" >/dev/null
[ ! -f "$work/src.tar.gz" ] || boat scp "$work/src.tar.gz" "$sandbox:job/src.tar.gz" >/dev/null
boat scp "$work/ghcr-token" "$sandbox:job/ghcr-token" >/dev/null
rm -f "$work/ghcr-token"

quoted=$(printf '%q ' "${args[@]}")
# shellcheck disable=SC2086
boat exec "$sandbox" --timeout 0 --stream -- \
  bash -c "chmod 600 job/ghcr-token && GHCR_USER=$(printf '%q' "$ghcr_user") bash job/montar-imagem.sh $quoted $variants"
boat scp "$sandbox:job/resultado.jsonl" "$work/resultado.jsonl" >/dev/null

echo
echo 'conferência no registro, fora da máquina de montagem:'
while read -r line; do
  tag=$(jq -r .tag <<<"$line")
  digest=$(jq -r .digest <<<"$line")
  seen=$(registry_digest "$IMAGE" "${tag##*:}")
  [ "$seen" = "$digest" ] || fail "$tag: o registro responde $seen, a montagem gravou $digest"
  echo "$line"
done <"$work/resultado.jsonl"

if [ "$mode" = montar ] && [ "$with_version" = 1 ]; then
  notes="${TMPDIR:-/tmp}/runtime-v$version-notas.md"
  {
    echo "Imagens de runtime $version, montadas do commit $sha:"
    echo
    jq -r --arg v "$version" 'select(.variante as $n | .tag | endswith(":" + $v + "-" + $n)) | "- `\(.tag)` (`\(.digest)`)"' "$work/resultado.jsonl"
  } >"$notes"
  echo
  echo "Para o backend oferecer esta versão, publique a release com uma conta que escreve no repositório:"
  echo "  gh release create runtime-v$version --target $sha --title 'Runtime $version' --notes-file $notes"
fi
