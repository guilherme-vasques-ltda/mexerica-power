// Proof branch only, never merged: on the Mac of mexerica-prova-motor.yml this checks the tab marker
// through macOS Accessibility. The workflow itself is unchanged.
import { spawnSync } from 'node:child_process'
const saida = process.argv[process.argv.indexOf('--saida') + 1]
spawnSync('git', ['sparse-checkout', 'disable'], { stdio: 'inherit' })
const roteiro = 'apps/desktop/scripts/mexerica/prova-ext/mark-motor.sh'
process.exit(spawnSync('/bin/bash', [roteiro, saida], { stdio: 'inherit' }).status ?? 1)
