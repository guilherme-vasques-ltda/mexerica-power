#!/bin/bash
# Mac do dono: assina com o Developer ID a CLI do Mac e os programas do runtime local do Mac, empacota e deixa
# tudo em <pasta>/publicar, pronto para o publicar-downloads.mjs. NAO publica.
#   bash assinar-cli-mac.sh <pasta> <versao>
# <pasta>/linux: so os .sha256 dos 4 pacotes de Linux, que nao vem ao Mac. <pasta>/mac: cli-<alvo>-unsigned.tar.gz e runtime-darwin-<arq>-unsigned.tar.gz.
# So para ensaio: ENSAIO_IDENTIDADE=<hash de um certificado de teste>; ENSAIO_ARQ="arm64" para uma arquitetura so.
set -euo pipefail
export COPYFILE_DISABLE=1 # sem atributos do Mac dentro dos pacotes
SRC=$(cd "${1:?Uso: assinar-cli-mac.sh <pasta> <versao>}" && pwd)
VERSAO=${2:?Uso: assinar-cli-mac.sh <pasta> <versao>}
ARQS=${ENSAIO_ARQ:-arm64 x64}
OUT="$SRC/publicar"
if [ -n "${ENSAIO_IDENTIDADE:-}" ]; then
  IDENTITY=$ENSAIO_IDENTIDADE; echo "ENSAIO: certificado de teste, nao publique"
else
  # A mesma identidade pode aparecer em mais de um chaveiro: vale so se todas tiverem o mesmo nome.
  names=$(security find-identity -v -p codesigning | grep '"Developer ID Application:' | sed -E 's/.*"(.*)"/\1/' | sort -u | wc -l | tr -d ' ')
  [ "$names" = 1 ] || { echo "PARE: esperava 1 identidade Developer ID Application, achei $names nomes"; exit 1; }
  IDENTITY=$(security find-identity -v -p codesigning | grep '"Developer ID Application:' | head -1 | awk '{print $2}')
fi
rm -rf "$OUT" && mkdir -p "$OUT"
work=$(mktemp -d) && trap 'rm -rf "$work"' EXIT
assina() { # <identificador> <arquivo>
  codesign --force --sign "$IDENTITY" --identifier "$1" --options runtime --timestamp "$2"
  codesign --verify --strict "$2"
  local info; info=$(codesign -dvv "$2" 2>&1)
  grep -qx "Identifier=$1" <<< "$info" && grep -q '^Timestamp=' <<< "$info" && grep -q 'flags=.*runtime' <<< "$info" || { echo "PARE: assinatura incompleta em $2"; exit 1; }
  echo "assinado: $1"
}
for a in $ARQS; do
  case $a in arm64) t=aarch64-apple-darwin; m=arm64;; x64) t=x86_64-apple-darwin; m=x86_64;; *) echo "PARE: $a"; exit 1;; esac
  c="$work/cli-$a" r="$work/rt-$a"; mkdir -p "$c" "$r"
  tar -xzf "$SRC/mac/cli-$t-unsigned.tar.gz" -C "$c"
  for b in mexerica nuphos; do
    [ "$(lipo -archs "$c/$b")" = "$m" ] || { echo "PARE: $b nao e $m"; exit 1; }
    assina ai.nuphos.cli "$c/$b"
  done
  if [ "$m" = "$(uname -m)" ]; then "$c/mexerica" --version | grep -q " $VERSAO\$" || { echo "PARE: a CLI nao diz $VERSAO"; exit 1; }; fi
  tar --no-xattrs -czf "$OUT/nuphos-$t.tar.gz" -C "$c" mexerica nuphos
  tar -xzf "$SRC/mac/runtime-darwin-$a-unsigned.tar.gz" -C "$r"
  # Todo programa do Mac na raiz do pacote precisa estar previsto aqui: um novo para o script.
  for f in "$r"/*; do
    [ -f "$f" ] && file -b "$f" | grep -q '^Mach-O.*executable' || continue
    n=$(basename "$f")
    [ "$(lipo -archs "$f")" = "$m" ] || { echo "PARE: $n nao e $m"; exit 1; }
    case $n in
      mac-screen-host|cua-permission|cua-driver|rtc-host|device-apps-helper|skyberga-*) assina "ai.nuphos.$n" "$f";;
      openab) ;; # nunca levou Developer ID; nao pede permissao do Mac
      *) echo "PARE: programa novo sem regra de assinatura: $n"; exit 1;;
    esac
  done
  for n in mac-screen-host cua-permission cua-driver rtc-host openab host.mjs manifest.json; do [ -e "$r/$n" ] || { echo "PARE: falta $n"; exit 1; }; done
  tar --no-xattrs -czf "$OUT/nuphos-agent-darwin-$a.tar.gz" -C "$r" .
done
cd "$OUT"
for f in nuphos-*.tar.gz; do shasum -a 256 "$f" > "$f.sha256"; done
shasum -a 256 -c ./*.sha256
n=$(ls nuphos-*.tar.gz | wc -l | tr -d ' ')
[ "$n" = $(( $(wc -w <<< "$ARQS") * 2 )) ] || { echo "PARE: achei $n pacotes de Mac"; exit 1; }
# Os pacotes de Linux ficam na contabo: aqui so entram as somas, que a chave de release assina.
cp "$SRC"/linux/nuphos-*.tar.gz.sha256 "$OUT"/
n=$(ls nuphos-*.sha256 | wc -l | tr -d ' ')
[ "$n" = 8 ] || { echo "PARE: esperava 8 somas, achei $n"; exit 1; }
echo "PRONTO: $OUT"
