#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
echo "## idiomas neste Mac"; "$LAB_ROOT/idiomas" 2>/dev/null
"$LAB_ROOT/instalar"; sleep 5; "$LAB_ROOT/idiomas" 2>/dev/null
echo "## voz"; node --experimental-strip-types --import ./lab/hooks.mjs lab/voz.ts
echo "## desenho"; echo "Pedido de teste" > /tmp/pedido.txt; open -a TextEdit /tmp/pedido.txt; sleep 4; node lab/desenho.mjs
echo "## fim"
