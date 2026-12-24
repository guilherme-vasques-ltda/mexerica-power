#!/bin/bash
. /tmp/prova.env
cd "$LAB_REPO" || exit 1
exec > "$LAB_OUT/prova.log" 2>&1
echo "product trees (electron, src, local-runtime, backend src, packages/skyberga): $(git rev-parse HEAD:apps/desktop/electron HEAD:apps/desktop/src HEAD:apps/desktop/local-runtime HEAD:apps/backend/src HEAD:packages/skyberga | cut -c1-12 | tr '\n' ' ')"
echo "form layout measurements"
base="$LAB_OUT"
bad=0
for i in 1 2 3 4 5 6 7 8; do
  export LAB_TRIAL="$i" LAB_DATA="$HOME/data/$i" LAB_OUT="$base/$i"
  mkdir -p "$LAB_DATA" "$LAB_OUT"
  /usr/bin/pkill -x Safari || true
  sleep 2
  if /usr/bin/pgrep -x Safari >/dev/null; then echo "stage $i not cold"; bad=1; continue; fi
  printf '' > /tmp/nota.txt
  /usr/bin/open -a TextEdit /tmp/nota.txt
  sleep 2
  echo "stage $i cold"
  "$LAB_EXEC" "$HOME/mesa" 2>&1 | grep -E '^app [0-9]+ '
  code="${PIPESTATUS[0]}"
  echo "stage $i exited $code"
  if [ "$code" != 0 ]; then bad=1;fi
done
echo "saida $bad"
echo "## fim"
