// Runs the same proof with both drivers on one machine, one after the other.
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { saida: { type: 'string' }, rodadas: { type: 'string', default: '3' } },
})
const ordem = readFileSync(new URL('ordem.txt', import.meta.url), 'utf8').trim().split(' ')

for (const versao of ordem) {
  const saida = path.join(path.resolve(values.saida), versao)

  console.log(`\n######## ${versao}`)
  const { status } = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('uma.mjs', import.meta.url)), '--saida', saida, '--rodadas', values.rodadas],
    { stdio: 'inherit', env: { ...process.env, MOTOR_VERSAO: versao }, timeout: 14 * 60_000 },
  )

  console.log(`######## ${versao} ended with ${status}`)
  for (const resto of ['motor', 'alvo']) rmSync(path.join(saida, resto), { recursive: true, force: true })
}
