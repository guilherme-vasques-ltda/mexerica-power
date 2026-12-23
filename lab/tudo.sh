#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
echo "## janela"; node lab/janela.mjs
echo "## fim"
