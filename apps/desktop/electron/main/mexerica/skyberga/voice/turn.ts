// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whose turn it is to talk, for the screen: told once per change, and again when the time is over.
import type { VoiceFacts } from '../../../../../../../packages/skyberga/src/voice-state.ts'

export type VoiceTurn = Pick<VoiceFacts, 'mic' | 'turn' | 'until' | 'reason'>

type Take = { mode: 'hold' | 'point' | 'wake'; ending: boolean } | null

export function createVoiceTurn(options: {
  take: () => Take
  /** The microphone told it is open, and nobody closed it. */
  open: () => boolean
  /** Until when words count without the name, on the clock of `performance`. */
  until: () => number | null
  reason: () => VoiceFacts['reason']
  level: (on: boolean) => void
  changed: () => void
}) {
  /** The name was heard in the words still coming. */
  let called = false
  let last = ''
  let over: ReturnType<typeof setTimeout> | undefined

  function read(): VoiceTurn {
    const take = options.take()
    const mic = options.open() && !take?.ending
    const until = options.until()

    if (take?.ending) return { mic, turn: 'understanding', until: null, reason: null }
    if (!mic || !take) return { mic, turn: null, until: null, reason: options.reason() }
    if (take.mode !== 'wake' || called) return { mic, turn: 'listening', until: null, reason: null }

    return {
      mic,
      turn: until === null ? null : 'listening',
      until: until === null ? null : Math.round(Date.now() + until - performance.now()),
      reason: null,
    }
  }

  function tell() {
    const now = read()
    const { mic, turn, reason } = now
    const until = options.until()
    const key = JSON.stringify([mic, turn, now.until === null ? null : until, reason])

    clearTimeout(over)
    if (until !== null) over = setTimeout(tell, until - performance.now() + 20)
    if (key === last) return
    last = key
    if (options.take()?.mode === 'wake' && mic) options.level(turn === 'listening')
    options.changed()
  }

  return {
    read,
    tell,
    heard(next: boolean) {
      called = next
      tell()
    },
    dispose: () => clearTimeout(over),
  }
}
