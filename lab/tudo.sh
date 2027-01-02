#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
"$LAB_ROOT/instalar"; sleep 5
for a in antes skyberga-asr; do LAB_ASR=$a node --experimental-strip-types --import ./lab/hooks.mjs lab/nao.ts; done
echo "## fim"
