#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
"$LAB_ROOT/instalar"; sleep 5; "$LAB_ROOT/idiomas" 2>/dev/null
for a in skyberga-asr asr-antes; do for t in limite preparo; do echo "## $a $t"; LAB_ASR=$a node --experimental-strip-types --import ./lab/hooks.mjs lab/$t.ts; done; done
echo "## fim"
