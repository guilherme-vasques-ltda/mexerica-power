#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
"$LAB_ROOT/instalar"; sleep 5; "$LAB_ROOT/idiomas" 2>/dev/null
for a in antes quatro skyberga-asr; do echo "## $a"; LAB_ASR=$a node --experimental-strip-types --import ./lab/hooks.mjs lab/fala.ts; done
ls -la "$HOME/Library/Caches/computer.mexerica.skyberga-asr"
echo "## fim"
