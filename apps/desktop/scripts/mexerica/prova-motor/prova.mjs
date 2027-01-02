// Temporary branch only: proves the Skyberga voice and drawing on a throwaway Mac.
import { spawnSync } from 'node:child_process'
const saida = process.argv[process.argv.indexOf('--saida') + 1]
spawnSync('git', ['sparse-checkout', 'disable'], { stdio: 'inherit' })
process.exit(spawnSync('/bin/bash', ['lab/preparar.sh', saida], { stdio: 'inherit' }).status ?? 1)
