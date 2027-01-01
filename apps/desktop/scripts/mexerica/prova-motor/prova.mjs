// Proof branch only, never merged: on the Mac of mexerica-prova-motor.yml this runs the proof of the
// installed app with Pi instead of the driver tasks. The workflow itself is unchanged.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const out = resolve(process.argv[process.argv.indexOf('--saida') + 1])
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })

run('git', ['sparse-checkout', 'disable'])
run(process.execPath, ['scripts/e2e/pi-installed-ci.mjs', '--out', out, '--build', '--move', '--cost', '--finish'])
