#!/bin/bash
. /tmp/prova.env; exec > "$LAB_OUT/prova.log" 2>&1; cd "$LAB_REPO"
echo "product trees (electron, local-runtime, backend src, packages/skyberga): $(git rev-parse HEAD:apps/desktop/electron HEAD:apps/desktop/local-runtime HEAD:apps/backend/src HEAD:packages/skyberga | cut -c1-12 | tr '\n' ' ')"
node --experimental-strip-types --import ./lab/hooks.mjs --import ./lab/tempo.mjs lab/etapas.ts; echo "saida $?"
echo "## fim"
