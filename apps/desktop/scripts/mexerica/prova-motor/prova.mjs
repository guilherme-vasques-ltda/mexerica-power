// A disposable local-only Swift fixture and installed Desktop proof for the Mac runner.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
const { values } = parseArgs({ options: { saida: { type: 'string' }, rodadas: { type: 'string' } } })
mkdirSync(values.saida, { recursive: true })
const p = spawnSync('/bin/bash', [join(import.meta.dirname, 'rodar.sh'), values.saida], { stdio: 'inherit' })
process.exitCode = p.status ?? 1
