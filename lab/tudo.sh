#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
echo "## idiomas neste Mac"; "$LAB_ROOT/idiomas"
echo "## voz"; node --experimental-strip-types --import ./lab/hooks.mjs lab/voz.ts
echo "## desenho"; node lab/desenho.mjs
echo "## fim"
