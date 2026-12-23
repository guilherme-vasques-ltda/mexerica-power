#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
echo "## idiomas neste Mac"; "$LAB_ROOT/idiomas" 2>/dev/null
"$LAB_ROOT/instalar"; sleep 5; "$LAB_ROOT/idiomas" 2>/dev/null
echo "## voz"; node --experimental-strip-types --import ./lab/hooks.mjs lab/voz.ts
echo "## fim"
