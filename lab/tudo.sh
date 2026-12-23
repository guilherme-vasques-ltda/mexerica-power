#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
echo "## idiomas"; "$LAB_ROOT/instalar"; sleep 5; "$LAB_ROOT/idiomas"
echo "## nome"; node lab/nome.mjs
rm -rf "$LAB_OUT/fala"
echo "## fim"
