#!/bin/bash
# Roda na maquina descartavel do Boat, em ~/job (src.tar.gz, linux-rust.sh, este arquivo). Nao publica nada.
#   bash linux-pacotes.sh <versao da CLI> <arvore git de apps/runtime/openab>
set -euxo pipefail
cd "$(dirname "$0")"
VERSION=$1 OPENAB_TREE=$2
NODE24='node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143'
NODE26='node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818'
BUN='oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18'
D='docker'; docker info >/dev/null 2>&1 || D='sudo -n docker'
U="$(id -u):$(id -g)"
umask 022
mkdir -p src out/bin out/linux && tar -xzf src.tar.gz -C src
$D run --rm -v "$PWD/src:/src" -v "$PWD/out:/out" -v "$PWD/linux-rust.sh:/linux-rust.sh:ro" ubuntu:22.04 bash /linux-rust.sh > rust.log 2>&1 || { tail -60 rust.log; exit 1; }
sudo -n chown -R "$U" out src
$D run --rm -u "$U" -e HOME=/tmp -e COREPACK_HOME=/tmp/corepack -e ELECTRON_SKIP_BINARY_DOWNLOAD=1 -v "$PWD/src:/src" -w /src/apps/desktop "$NODE24" \
  corepack pnpm install --frozen-lockfile --ignore-scripts --reporter=silent
$D run --rm -u "$U" -v "$PWD/src:/src" -w /src/apps/desktop "$BUN" \
  bun build electron/main/local-runtime/cli-host.ts --target=node --format=esm --external @napi-rs/keyring --outfile /src/host.mjs
# Desde a 0.41.0 o prepare.mjs baixa o Cua Driver do Linux com curl, que a imagem slim nao traz.
printf 'FROM %s\nRUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates\n' "$NODE26" | $D build -q -t cli-prepara -
for arch in x64 arm64; do
  $D run --rm -u "$U" -e HOME=/tmp -v "$PWD/src:/src" -v "$PWD/out/bin:/bins:ro" -w /src/apps/desktop cli-prepara \
    node local-runtime/prepare.mjs --targets linux-$arch --openab /bins/openab-linux-$arch --require
  dir=src/apps/desktop/build/local-runtime/linux-$arch
  cp src/host.mjs "$dir/host.mjs"
  jq --arg c "$OPENAB_TREE" '.openabCommit = $c' "$dir/manifest.json" > m.tmp && cat m.tmp > "$dir/manifest.json"
  ($D run --rm -u "$U" -v "$PWD/$dir:/agent:ro" "$NODE26" node /agent/host.mjs 2>&1 || true) | grep -F 'NUPHOS_AGENT_HOME is not set'
  tar -czf out/linux/nuphos-agent-linux-$arch.tar.gz --owner=0 --group=0 -C "$dir" .
done
for t in x86_64 aarch64; do
  [ -s "out/bin/cli-$t-unknown-linux-musl/mexerica" ]
  tar -czf "out/linux/nuphos-$t-unknown-linux-musl.tar.gz" --owner=0 --group=0 -C "out/bin/cli-$t-unknown-linux-musl" mexerica nuphos
done
[ "$(out/bin/cli-x86_64-unknown-linux-musl/mexerica --version | awk '{print $NF}')" = "$VERSION" ]
(cd out/linux && for f in *.tar.gz; do sha256sum "$f" > "$f.sha256"; done && sha256sum -c ./*.sha256)
echo PACOTES-OK
