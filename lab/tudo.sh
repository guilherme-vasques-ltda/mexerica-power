#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
node --experimental-strip-types --import ./lab/hooks.mjs lab/etapas.ts; echo "saida $?"
echo "## fim"
