#!/bin/bash
# Confere os pacotes de Mac assinados: assinatura, nomes, permissoes e se cada programa abre. Sai com erro se algo falhar.
#   bash conferir-mac-assinado.sh <versao>
set -uo pipefail; umask 022
E=$(cd "$(dirname "$0")" && pwd); cd "$E"; P=/usr/bin:/bin:/usr/sbin:/sbin; NODE=$(command -v node); V=${1:?Uso: conferir-mac-assinado.sh <versao>}; T=$(mktemp -d); bad=0
lim(){ perl -e 'alarm shift; exec @ARGV' "$@"; }
r(){ if [ "$1" = 0 ]; then echo "PASS $2"; else echo "FAIL $2"; bad=1; fi; }
# So o ensaio aceita um certificado de teste.
dono(){ [ -n "${ENSAIO_IDENTIDADE:-}" ] || { grep -qx TeamIdentifier=XYTFAFLUK9 <<<"$1" && grep -q '^Authority=Developer ID Application' <<<"$1"; }; }
m(){ tar -tvzf "$1" | awk '{print $1,$NF}' | sort -k2; }
for a in ${ENSAIO_ARQ:-arm64 x64}; do [ $a = arm64 ] && t=aarch64 m=arm64 || { t=x86_64; m=x86_64; }
echo "== $a"; mkdir -p $T/$a/{cli,rt,cli0,rt0,casa}
CLI=publicar/nuphos-$t-apple-darwin.tar.gz RT=publicar/nuphos-agent-darwin-$a.tar.gz C0=mac/cli-$t-apple-darwin-unsigned.tar.gz R0=mac/runtime-darwin-$a-unsigned.tar.gz
cmp -s <(m $CLI) <(m $C0); r $? "CLI: mesmos nomes e permissoes do original"
cmp -s <(m $RT) <(m $R0); r $? "Agent: mesmos nomes e permissoes do original"
tar -xzf $CLI -C $T/$a/cli; tar -xzf $RT -C $T/$a/rt; tar -xzf $C0 -C $T/$a/cli0; tar -xzf $R0 -C $T/$a/rt0
n=0; for f in $T/$a/cli/* $T/$a/rt/*; do [ -f "$f" ] && file -b "$f" | grep -q '^Mach-O.*executable' || continue
b=$(basename $f); [ $b = openab ] && continue; case $b in mexerica|nuphos) id=ai.nuphos.cli;; *) id=ai.nuphos.$b;; esac
i=$(codesign -dvv "$f" 2>&1); codesign --verify --strict "$f" 2>/dev/null && [ "$(lipo -archs $f)" = $m ] && grep -qx "Identifier=$id" <<<"$i" && dono "$i" && grep -q 'flags=.*runtime' <<<"$i" && grep -q ^Timestamp= <<<"$i"; r $? "assinatura $b"; n=$((n+1)); done
[ $n -ge 9 ]; r $? "programas assinados: $n"
echo "$(diff -rq $T/$a/cli0 $T/$a/cli; diff -rq $T/$a/rt0 $T/$a/rt)" | grep -c differ | sed 's/^/arquivos diferentes do original: /'
X="env -i PATH=$P HOME=$T/$a/casa TMPDIR=$T"
o=$($X NUPHOS_ARCHIVE=$E/$CLI NUPHOS_VERSION=$V /usr/bin/arch -$m /bin/sh $E/install.sh 2>&1); grep -q "Installed mexerica $V" <<<"$o"; r $? "install.sh instala a $V"
[ "$($X $T/$a/casa/.local/share/mexerica/bin/mexerica --version)" = "mexerica $V" ]; r $? "a CLI instalada abre"
grep -q 'NUPHOS_AGENT_HOME is not set' <<<"$(lim 30 $X $NODE $T/$a/rt/host.mjs 2>&1)"; r $? "host carrega"
lim 60 $X $NODE openab-acp.mjs $T/$a/rt/openab >/dev/null; r $? "openab atende no ACP"
lim 30 $X $T/$a/rt/cua-driver --version; r $? "cua-driver abre"
lim 5 $X $T/$a/rt/rtc-host </dev/null >/dev/null 2>&1; r $? "rtc-host abre e sai limpo"
done
rm -rf $T; shasum -a 256 -c esperado.txt; r $? "originais intactos"; (cd publicar && for f in nuphos-*.tar.gz; do shasum -a 256 -c "$f.sha256" || exit 1; done); r $? "somas dos pacotes de Mac"
[ $bad = 0 ] && echo CONFERIDO || { echo FALHOU; exit 1; }
