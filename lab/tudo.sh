#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
"$LAB_ROOT/instalar"; sleep 5
echo "## novo"; node --experimental-strip-types --import ./lab/hooks.mjs lab/sim.ts
echo "## velho"; LAB_VELHO=1 node --experimental-strip-types --import ./lab/hooks.mjs lab/sim.ts
echo "## fim"
