// The first time OpenCode 2.x opens it brings the conversations of 1.x along, in the background and already
// answering. Until it is done, a conversation it has not reached yet is "not found", and the runtime would
// go on in an empty one. OpenCode keeps the progress in its own database, which is only read here.
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const KEY = 'migration.v1-v2'
// Under the two minutes the runtime gives a conversation to open.
const LIMIT_MS = 100_000
const POLL_MS = 200

async function importing(file) {
  let database
  try {
    const { DatabaseSync } = await import('node:sqlite')
    database = new DatabaseSync(file, { readOnly: true })
    const row = database.prepare('select value from kv where key = ?').get(KEY)

    return row !== undefined && JSON.parse(row.value).phase !== 'completed'
  } catch (error) {
    // Busy: OpenCode is writing to it.
    return /locked|busy/iu.test(error.message)
  } finally {
    database?.close()
  }
}

/** Resolves once OpenCode 2.x has brought the conversations of 1.x, or after `limitMs`. */
export async function openCodeImported(env, { limitMs = LIMIT_MS, pollMs = POLL_MS } = {}) {
  const data = env.XDG_DATA_HOME || join(env.HOME || env.USERPROFILE || '', '.local', 'share')
  const deadline = Date.now() + limitMs
  const database = env.OPENCODE_DB || join(data, 'opencode', 'opencode.db')
  while (Date.now() < deadline && (await importing(database))) await sleep(pollMs)
}
