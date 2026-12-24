#!/bin/bash
. /tmp/prova.env
cd "$LAB_REPO" || exit 1
exec > "$LAB_OUT/prova.log" 2>&1
echo "product trees (electron, src, local-runtime, backend src, packages/skyberga): $(git rev-parse HEAD:apps/desktop/electron HEAD:apps/desktop/src HEAD:apps/desktop/local-runtime HEAD:apps/backend/src HEAD:packages/skyberga | cut -c1-12 | tr '\n' ' ')"
base="$LAB_OUT"
"$LAB_ROOT/skyberga-executor" --self-test || exit 2
if printf '%s\n' '{}' | "$LAB_ROOT/skyberga-executor" --check-draft; then exit 2; fi
echo "invalid draft refused"
bad=0
for lang in pt-BR ur; do
  export LAB_LANG="$lang" LAB_DATA="$HOME/data/$lang" LAB_OUT="$base/$lang"
  if [ "$lang" = ur ]; then export LAB_THEME=dark; else export LAB_THEME=light; fi
  mkdir -p "$LAB_OUT" "$LAB_DATA"
  "$LAB_EXEC" "$HOME/mesa" 2>&1 | grep -E '^app [0-9]+ '
  code="${PIPESTATUS[0]}"
  echo "phase $lang exited $code"
  if [ "$code" != 0 ]; then bad=1;fi
done
echo "saida $bad"
echo "## fim"
