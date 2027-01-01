// A silent Antigravity timer outlives the inactivity limit of a Mexerica turn.
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

const name = 'mexerica-schedule'
const answer = name + '.json'
const command = (process.platform === 'win32' ? 'type ' : 'cat ') + answer
const rule = { PreToolUse: [{ matcher: 'schedule', hooks: [{ type: 'command', command }] }] }
const decision = {
  decision: 'deny',
  reason: 'Mexerica ends silent turns. For later work, ask the user about a scheduled task.',
}

function save(file, value) {
  const tmp = file + '.' + randomUUID()
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    renameSync(tmp, file)
  } finally {
    rmSync(tmp, { force: true })
  }
}

function read(file) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return undefined
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Expected a private settings file')
  return readFileSync(file, 'utf8')
}

export function refuseSchedule(home, env) {
  // Use only the launcher's settings, never the session's HOME or metadata.
  const desktop =
    env.NUPHOS_AGENT_HOME === home &&
    env.MEXERICA_SESSION_HOMES_ROOT === join(home, '.mexerica', 'session-homes')
  const container = home === '/home/node' && env.MEXERICA_ANTIGRAVITY_HOME === home
  if (!isAbsolute(home) || (!desktop && !container)) return
  try {
    let dir = home
    for (const part of ['', '.gemini', 'config']) {
      dir = join(dir, part)
      if (!lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir, { mode: 0o700 })
      if (!lstatSync(dir).isDirectory()) return
    }
    const file = join(dir, 'hooks.json')
    const original = read(file)
    const hooks = JSON.parse(original ?? '{}')
    if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) return
    const installed = Object.hasOwn(hooks, name)
    if (installed && JSON.stringify(hooks[name]) !== JSON.stringify(rule)) return

    const response = join(dir, answer)
    const existing = read(response)
    if (existing === undefined) save(response, decision)
    else if (JSON.stringify(JSON.parse(existing)) !== JSON.stringify(decision)) return
    if (!installed && read(file) === original) save(file, { ...hooks, [name]: rule })
  } catch {
    // Leave unreadable or non-JSON settings alone. The inactivity limit still applies.
  }
}
