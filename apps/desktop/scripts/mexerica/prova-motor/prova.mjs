// Proof branch only, never merged: on the Mac of mexerica-prova-motor.yml this compares the page tasks
// of Skyberga with and without the extension. The workflow itself is unchanged.
import { spawnSync } from 'node:child_process'
const saida = process.argv[process.argv.indexOf('--saida') + 1]
spawnSync('git', ['sparse-checkout', 'disable'], { stdio: 'inherit' })
const roteiro = 'apps/desktop/scripts/mexerica/prova-ext/prepare.sh'
process.exit(spawnSync('/bin/bash', [roteiro, saida], { stdio: 'inherit' }).status ?? 1)
