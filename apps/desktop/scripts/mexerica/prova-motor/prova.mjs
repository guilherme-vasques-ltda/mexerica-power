// Disposable proof, never merged: builds the app of this branch, installs it and runs the proof.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { saida: { type: 'string' }, rodadas: { type: 'string' } } })
const out = path.resolve(values.saida)
mkdirSync(out, { recursive: true })
execFileSync('bash', [path.join(import.meta.dirname, 'montar.sh')], {
  stdio: 'inherit',
  env: { ...process.env, SAIDA: out },
})
process.exit()
