# shellcheck shell=bash
# Sourced by publicar-no-boat.sh and montar-imagem.sh.
#
# manifest_digest <curl-config> <work-dir> <ghcr.io/owner/name> <tag>
# Asks the registry for the tag's manifest. Prints its digest on HTTP 200, prints
# nothing on an explicit HTTP 404 and returns 1 on anything else: a 200 without a
# valid digest, another status, a redirect or a failed request.
manifest_digest() {
  local auth=$1 dir=$2 name=${3#ghcr.io/} tag=$4 token status digest
  token=$(curl -fsS --proto '=https' --max-redirs 0 -K "$auth" \
    "https://ghcr.io/token?service=ghcr.io&scope=repository:$name:pull" | jq -er .token) || {
    echo "o GHCR não deu acesso de leitura a $name" >&2
    return 1
  }
  (umask 077 && printf 'Authorization: Bearer %s\n' "$token" >"$dir/ghcr-read-header")
  : >"$dir/manifest-headers"
  status=$(curl -sS --proto '=https' --max-redirs 0 -o /dev/null -D "$dir/manifest-headers" -w '%{http_code}' -I \
    -H @"$dir/ghcr-read-header" \
    -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json' \
    "https://ghcr.io/v2/$name/manifests/$tag") || {
    echo "o GHCR não respondeu sobre $name:$tag" >&2
    return 1
  }
  case "$status" in
    200)
      digest=$(tr -d '\r' <"$dir/manifest-headers" | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: *//p' | head -n 1)
      if [[ ! "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
        echo "o GHCR respondeu 200 sem digest válido sobre $name:$tag" >&2
        return 1
      fi
      printf '%s\n' "$digest"
      ;;
    404) ;;
    *)
      echo "o GHCR respondeu ${status:-nada} sobre $name:$tag" >&2
      return 1
      ;;
  esac
}

# index_platforms < index.json
# Prints the "os/architecture" of every descriptor in an image index, space separated.
# Fails unless the input is an index whose every descriptor names a non-blank os
# and architecture, so an unknown platform never passes for a missing one.
index_platforms() {
  jq -er '
    def named: type == "string" and test("\\S");
    if (.manifests | type) == "array"
      and all(.manifests[]; (.platform.os | named) and (.platform.architecture | named))
    then [.manifests[].platform | "\(.os)/\(.architecture)"] | join(" ")
    else error("plataforma indeterminada") end'
}
