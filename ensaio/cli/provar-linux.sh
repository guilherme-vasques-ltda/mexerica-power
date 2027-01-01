#!/bin/bash
# Na maquina descartavel, depois do PACOTES-OK: confere os 4 pacotes de Linux rodando o que esta DENTRO deles.
set -euo pipefail
cd ~/job; V=$1; rm -rf prova && mkdir prova
docker run --privileged --rm tonistiigi/binfmt@sha256:400a4873b838d1b89194d982c45e5fb3cda4593fbfd7e08a02e76b03b21166f0 --install arm64 >/dev/null
(cd out/linux && sha256sum -c ./*.sha256)
for a in x64:amd64:x86_64 arm64:arm64:aarch64; do IFS=: read -r t p m <<<"$a"
  mkdir -p prova/$t/{cli,rt}; tar -xzf out/linux/nuphos-$m-unknown-linux-musl.tar.gz -C prova/$t/cli; tar -xzf out/linux/nuphos-agent-linux-$t.tar.gz -C prova/$t/rt
  for b in mexerica nuphos; do docker run --rm --platform linux/$p -v "$PWD/prova/$t/cli:/c:ro" debian:12-slim /c/$b --version | grep -x ".* $V"; done
  docker run --rm --platform linux/$p -v "$PWD/prova/$t/rt:/rt:ro" -v "$PWD/src/apps/desktop/scripts/mexerica:/s:ro" node:24-bookworm-slim node /s/openab-acp.mjs /rt/openab
  jq -c '[.openab,.openabCommit,.adapters["claude-code"].version]' prova/$t/rt/manifest.json; file -b prova/$t/rt/openab | cut -c1-70
done
rm -rf prova; echo LINUX-OK
