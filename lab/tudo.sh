#!/bin/bash
. /tmp/prova.env
cd "$LAB_REPO" || exit 1
exec > "$LAB_OUT/prova.log" 2>&1
echo "product trees (electron, src, local-runtime, backend src, packages/skyberga): $(git rev-parse HEAD:apps/desktop/electron HEAD:apps/desktop/src HEAD:apps/desktop/local-runtime HEAD:apps/backend/src HEAD:packages/skyberga | cut -c1-12 | tr '\n' ' ')"
"$LAB_EXEC" "$HOME/mesa" 2>&1 | grep -E '^app [0-9]+ '
echo "saida ${PIPESTATUS[0]}"
echo "## fim"
