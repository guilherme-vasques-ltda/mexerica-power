// Proof branch only, never merged: on the Mac of mexerica-prova-motor.yml this runs the proofs of the
// published app with Pi instead of the driver tasks. The workflow itself is unchanged.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const out = resolve(process.argv[process.argv.indexOf('--saida') + 1])
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })

run('git', ['sparse-checkout', 'disable'])
let failed = 0
for (const [round, proofs] of [
  ['1', ['--switch', '--move', '--finish']],
  ['2', ['--move']],
]) {
  try {
    run(process.execPath, [
      'scripts/e2e/pi-installed-ci.mjs',
      '--out',
      `${out}/${round}`,
      '--published',
      '0.188.1',
      ...proofs,
    ])
  } catch (error) {
    failed++
    console.log(String(error))
  }
}
process.exitCode = failed ? 1 : 0
