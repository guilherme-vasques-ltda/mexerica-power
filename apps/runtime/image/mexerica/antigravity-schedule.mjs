// What would keep an Antigravity turn open for good: its own silent timer, which outlives the
// inactivity limit of a Mexerica turn, and a model that only sends empty replies.
import { randomUUID } from 'node:crypto'
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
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

// `agy` gives up on every other bad reply after asking again four times.
const MAX_EMPTY_REPLIES = 5
const TRANSCRIPT_TAIL = 256 * 1024

/**
 * Why a turn will never end: `agy` asks the model again, without limit or delay, each time a
 * reply holds neither text nor a tool call, and reports that only in the session's transcript.
 */
export function emptyReplies(home, sessionId) {
  const logs = join('brain', sessionId, '.system_generated', 'logs')
  let lines
  try {
    const file = openSync(join(home, '.gemini', 'antigravity-cli', logs, 'transcript.jsonl'), 'r')
    try {
      const tail = Buffer.alloc(TRANSCRIPT_TAIL)
      const start = Math.max(0, fstatSync(file).size - TRANSCRIPT_TAIL)
      lines = tail.toString('utf8', 0, readSync(file, tail, 0, TRANSCRIPT_TAIL, start)).split('\n')
    } finally {
      closeSync(file)
    }
  } catch {
    return undefined
  }
  let empty = 0
  for (const line of lines.reverse()) {
    let step
    try {
      step = JSON.parse(line)
    } catch {
      // A line still being written, or cut by the tail.
      continue
    }
    if (step.error?.includes('model output must contain either output text or tool calls')) empty++
    // Anything but the empty reply before each error is the turn moving on.
    else if (step.type !== 'PLANNER_RESPONSE' || step.content || step.tool_calls) break
    if (empty === MAX_EMPTY_REPLIES)
      return `The model sent ${empty} empty replies in a row. Try again, or switch to another model.`
  }
  return undefined
}
