import { spawnSync } from 'node:child_process'
const saida = process.argv[process.argv.indexOf('--saida') + 1]
spawnSync('git', ['sparse-checkout', 'disable'], { stdio: 'inherit' })
process.exit(spawnSync('/bin/bash', ['apps/desktop/scripts/mexerica/prova-maos/visto.sh', saida], { stdio: 'inherit' }).status ?? 1)
