import { spawnSync } from 'node:child_process'
const saida = process.argv[process.argv.indexOf('--saida') + 1]
spawnSync('git', ['sparse-checkout', 'disable'], { stdio: 'inherit' })
const roteiro = 'apps/desktop/scripts/mexerica/prova-maos/preparar.sh'
process.exit(spawnSync('/bin/bash', [roteiro, saida], { stdio: 'inherit' }).status ?? 1)
