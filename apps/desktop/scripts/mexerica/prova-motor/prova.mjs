// Disposable proof, never merged.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
const out = resolve(process.argv[process.argv.indexOf('--saida') + 1]); mkdirSync(out, { recursive: true })
execFileSync('git', ['sparse-checkout', 'disable'], { stdio: 'inherit' })
execFileSync(process.execPath, [join(import.meta.dirname, 'motor.mjs'), join(out, 'motor.txt')], { stdio: 'inherit' })
