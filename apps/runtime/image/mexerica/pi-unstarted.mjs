// Mexerica (MEP-3161): proof, on disk, that Pi has begun nothing of the prompt it is answering. Pi
// writes the marker its runtime names (undelivered_prompts.rs) as the prompt starts and takes it away
// before its first tool. After a crash the server takes what is left, once, and has the prompt
// answered again. Whoever removes the file has the claim: when it was not Pi, no tool of that prompt runs.
import {
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PI_UNSTARTED = fileURLToPath(import.meta.url)
export const UNSTARTED_META = 'ai.nuphos/unstartedMarker'

const CUT = new Set(['aborted', 'error'])
const named = (agentDir) => join(agentDir, 'mexerica-unstarted')

/** Names the marker of the prompt about to go to Pi; none leaves that prompt without proof. */
export function nameUnstarted(agentDir, marker) {
  if (!agentDir) return
  try {
    rmSync(named(agentDir), { force: true })
    // `wx`: never through a link put there meanwhile.
    if (typeof marker === 'string')
      writeFileSync(named(agentDir), marker, { mode: 0o600, flag: 'wx' })
  } catch {
    // The prompt goes all the same.
  }
}

/** The removal must outlive a crash before the tool starts. Windows opens no folder. */
function keep(file) {
  if (process.platform === 'win32') return
  const folder = openSync(dirname(file), 'r')
  try {
    fsyncSync(folder)
  } finally {
    closeSync(folder)
  }
}

export default function unstarted(pi) {
  const agentDir = process.env.PI_CODING_AGENT_DIR
  let marker
  let taken = false

  const drop = () => {
    const file = marker
    marker = undefined
    if (!file) return
    try {
      unlinkSync(file)
      keep(file)
    } catch {
      // The server took it, or nobody can tell: the prompt is no longer ours until the next one starts.
      taken = true
    }
  }

  pi.on('before_agent_start', () => {
    drop()
    taken = false
    if (!agentDir) return
    try {
      const file = readFileSync(named(agentDir), 'utf8')
      // It names one prompt: what starts after it has no proof.
      rmSync(named(agentDir))
      closeSync(openSync(file, 'wx', 0o600))
      try {
        keep(file)
        marker = file
      } catch {
        rmSync(file, { force: true })
      }
    } catch {
      // Without proof the person is told of a crash and decides.
    }
  })
  // What the person adds meanwhile would be lost with a second answer to the first message.
  pi.on('input', ({ streamingBehavior }) => {
    if (streamingBehavior) drop()
  })
  pi.on('tool_call', () => {
    drop()
    return taken
      ? {
          block: true,
          reason: 'The connection dropped and this request was handed over. Stop here.',
        }
      : undefined
  })
  // An answer that ended needs no proof. One cut short keeps it: Pi also ends so when what runs beside
  // it goes first, be it the program that started it or its way to the AI. The server asks for the
  // proof only when Pi is gone, and a Stop takes it away by itself (undelivered_prompts.rs).
  pi.on('agent_end', ({ messages = [] }) => {
    const last = messages.findLast(({ role }) => role === 'assistant')
    if (!CUT.has(last?.stopReason)) drop()
  })
}
