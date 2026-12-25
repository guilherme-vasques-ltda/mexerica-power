// Runs the same proof with both drivers on one machine, one after the other.
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { saida: { type: 'string' }, rodadas: { type: 'string', default: '3' } },
})
const ordem = readFileSync(new URL('ordem.txt', import.meta.url), 'utf8').trim().split('\n')[process.platform === 'win32' ? 1 : 0].split(' ')

for (const caso of ordem) {
  // 'version+0' is that version told not to wait for a new window after each action.
  const [versao, espera] = caso.split('+')
  const saida = path.join(path.resolve(values.saida), caso)

  console.log(`\n######## ${caso}`)
  const { status } = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('uma.mjs', import.meta.url)), '--saida', saida, '--rodadas', values.rodadas],
    { stdio: 'inherit', env: { ...process.env, MOTOR_VERSAO: versao, ...(espera ? { CUA_DRIVER_WINDOW_CHANGE_TIMEOUT_MS: espera } : {}) }, timeout: (process.platform === 'win32' ? 11 : 17) * 60_000 },
  )

  console.log(`######## ${caso} ended with ${status}`)
  for (const resto of ['motor', 'alvo', `cua-driver-rs-${versao}-darwin-universal.tar.gz`, `cua-driver-rs-${versao}-windows-x86_64.zip`]) rmSync(path.join(saida, resto), { recursive: true, force: true })
}
