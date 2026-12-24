#!/bin/bash
. /tmp/prova.env
cd "$LAB_REPO" || exit 1
exec > "$LAB_OUT/prova.log" 2>&1
echo "product trees (electron, src, local-runtime, backend src, packages/skyberga): $(git rev-parse HEAD:apps/desktop/electron HEAD:apps/desktop/src HEAD:apps/desktop/local-runtime HEAD:apps/backend/src HEAD:packages/skyberga | cut -c1-12 | tr '\n' ' ')"
echo "control trees: $(git -C "$HOME/control" rev-parse HEAD:apps/desktop/electron HEAD:apps/desktop/src HEAD:apps/desktop/local-runtime HEAD:apps/backend/src HEAD:packages/skyberga | cut -c1-12 | tr '\n' ' ')"
base="$LAB_OUT"
bad=0
for i in 1 2 3 4 5; do
  if (((i+LAB_ORDER)%2==1)); then order='control product'; else order='product control'; fi
  for candidate in $order; do
    if [ "$candidate" = control ]; then
      export LAB_ROOT="$HOME/control-rt"
      mesa="$HOME/baseline"
    else
      export LAB_ROOT="$HOME/rt"
      mesa="$HOME/mesa"
    fi
    export LAB_TRIAL="$i-$candidate"
    export LAB_DATA="$HOME/data/$LAB_TRIAL" LAB_OUT="$base/$LAB_TRIAL"
    mkdir -p "$LAB_DATA" "$LAB_OUT"
    /usr/bin/pkill -x Safari || true
    sleep 2
    if /usr/bin/pgrep -x Safari >/dev/null; then echo "stage $LAB_TRIAL not cold"; bad=1; continue; fi
    printf '' > /tmp/nota.txt
    /usr/bin/open -a TextEdit /tmp/nota.txt
    sleep 2
    echo "stage $LAB_TRIAL cold"
    "$LAB_EXEC" "$mesa" 2>&1 | grep -E '^app [0-9]+ '
    code="${PIPESTATUS[0]}"
    echo "stage $LAB_TRIAL exited $code"
    if [ "$code" != 0 ]; then bad=1;fi
  done
done
"$HOME/rt/skyberga-guard" --self-test || bad=1
"$HOME/rt/skyberga-executor" --self-test || bad=1
echo "saida $bad"
echo "## fim"
