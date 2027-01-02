// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The one state of Skyberga that every screen shows. It is worked out from facts, in one order, so
// two places never tell different stories, and the microphone sign follows `mic` and nothing else.

/** From what matters most to the person to what matters least. */
export const VOICE_STATES = [
  'asking',
  'blocked',
  'paused',
  'speaking',
  'listening',
  'understanding',
  'working',
  'mic-off',
  'sleeping',
  'ready',
] as const
export const MISSING = ['microphone', 'speech', 'accessibility', 'screen'] as const
export const MIC_OFF = ['muted', 'missing', 'password'] as const

export type VoiceState = {
  state: (typeof VOICE_STATES)[number]
  mic: 'open' | 'closed'
  /** With `blocked`. */
  missing?: (typeof MISSING)[number]
  /** With `mic-off`. */
  reason?: (typeof MIC_OFF)[number]
  /** With `listening`: when it ends by itself, in milliseconds of the clock. */
  until?: number
}

export type VoiceFacts = {
  /** It waits for an answer, or for something only the person can do. */
  asking: boolean
  /** The permission without which what was asked cannot be done. */
  missing: (typeof MISSING)[number] | null
  paused: boolean
  speaking: boolean
  /** Whether the microphone is really open, here or in Live. */
  mic: boolean
  /** The person has the word: called, holding the button, or going on after an answer. */
  turn: 'listening' | 'understanding' | null
  until: number | null
  working: boolean
  /** The person chose to be able to call it by name. */
  callable: boolean
  reason: (typeof MIC_OFF)[number] | null
}

export function voiceStateOf(facts: VoiceFacts): VoiceState {
  const mic = facts.mic ? 'open' : 'closed'

  if (facts.asking) return { state: 'asking', mic }
  if (facts.missing) return { state: 'blocked', mic, missing: facts.missing }
  if (facts.paused) return { state: 'paused', mic }
  if (facts.speaking) return { state: 'speaking', mic }
  if (facts.turn === 'listening' && facts.mic)
    return { state: 'listening', mic, ...(facts.until !== null && { until: facts.until }) }
  if (facts.turn === 'understanding') return { state: 'understanding', mic }
  if (facts.working) return { state: 'working', mic }
  if (!facts.callable) return { state: 'ready', mic }

  return facts.mic
    ? { state: 'sleeping', mic }
    : { state: 'mic-off', mic, reason: facts.reason ?? 'missing' }
}

const among = (list: readonly string[], value: unknown) => list.some((item) => item === value)

export function isVoiceState(v: unknown): v is VoiceState {
  if (typeof v !== 'object' || v === null) return false
  const { state, mic, missing, reason, until, ...rest } = v as Record<string, unknown>

  return (
    Object.keys(rest).length === 0 &&
    among(VOICE_STATES, state) &&
    (mic === 'open' || mic === 'closed') &&
    (missing === undefined || among(MISSING, missing)) &&
    (reason === undefined || among(MIC_OFF, reason)) &&
    (until === undefined || (typeof until === 'number' && Number.isFinite(until)))
  )
}
