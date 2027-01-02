#!/bin/bash
. /tmp/prova.env; export PARTE=$(cat "$LAB_REPO/lab/parte"); exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
"$LAB_ROOT/instalar"; sleep 5
NOTAS=/tmp/notas.log node --experimental-strip-types --import ./lab/hooks.mjs lab/mede.ts
echo "## fim"
