import { paceOf } from '../voice-tuning'

import type { Pace } from '../voice-tuning'

/** The relay's own socket protocol with the apps, the same for every provider (version 1). */
export const RELAY_PROTOCOL = 1
export const RELAY_AUDIO = 'pcm16-24k'
/** PCM16 LE mono at 24 kHz, both ways. */
export const RELAY_RATE = 24_000
export const FRAME_MAX_BYTES = 8192
export const TEXT_MAX_BYTES = 1024
/** Silences a person may pick before a call ends, in seconds. */
export const SILENCE_CHOICES = [30, 60, 120, 300] as const
/** The version of Google's terms a Gemini call needs accepted (gemini-terms.ts). */
export const GEMINI_TERMS_VERSION = 1
/** The version of the choice to let a Gemini call reach the Bot (gemini-bot.ts). */
export const GEMINI_BOT_VERSION = 1

/** Every way a call ends; the apps translate the code, the server never sends text. */
export type EndReason =
  | 'silence'
  | 'goodbye'
  | 'limit'
  | 'hangup'
  | 'dropped'
  | 'provider'
  | 'key'
  | 'busy'
  | 'protocol'
  | 'server'
  /** The person withdrew the AI sharing consent, started deleting the account or lost access. */
  | 'consent'
  /** The provider's connection reached its own time limit (Gemini, ~10 min); call again. */
  | 'connection'
  /** The connection to the voice provider was lost and could not be opened again. */
  | 'lost'

/** The app's side of a call: a WebSocket in production. */
export type AppSocket = {
  send: (data: string | Uint8Array) => boolean
  close: (code?: number, reason?: string) => void
  /** Bytes still waiting to reach the app. */
  bufferedAmount: () => number
}

/** What a call leaves in the log: ids, counts, durations and codes, never words or audio. */
export type CallSummary = {
  reason: EndReason
  seconds: number
  usageSeconds?: number
  droppedIn: number
  droppedOut: number
  /** Provider sessions opened to replace a lost one; absent when none was. */
  reopened?: number
  unknown: number
  /** From the app's connection to a call that hears, when it got there. */
  openMs?: number
}

/** What an app may send: audio as binary frames and these few controls, nothing else. */
export type AppMessage =
  | { type: 'audio'; pcm: Uint8Array }
  | { type: 'mute'; on: boolean }
  /** One of the three paces, never words: the server writes what the voice model is told. */
  | { type: 'pace'; value: Pace }
  | { type: 'played'; seq: number; ms: number }
  | { type: 'hangup' }
  | { type: 'pong'; n: number }
  /** A button for the yes or no being read, only from a call opened with `cards` or `opens`. */
  | { type: 'answer'; card: string; allow: boolean }
  /**
   * Another conversation whose waits are read now, or null to go back to the call's own; only from a
   * call opened with `opens`.
   */
  | { type: 'waiting'; session: string | null }
  /** Whether the iPhone can start an automation at the place asked about; it never names another. */
  | { type: 'place'; id: string; state: PlaceState }
  | { type: 'place_created'; id: string; ok: boolean }

/** `permission`: the app may not know when the person arrives; `full`: no room for one more place. */
const PLACE_STATES = ['ready', 'unknown', 'permission', 'full'] as const

export type PlaceState = (typeof PLACE_STATES)[number]

/**
 * `read` once the voice read all of it: a yes counts from then on. `gone` was answered somewhere
 * else, changed or ran out of time, and `screen` is what only the screen can take.
 */
export type CardState = 'read' | 'allowed' | 'denied' | 'answered' | 'gone' | 'screen'

export type ServerMessage =
  | {
      type: 'ready'
      protocol: number
      audio: string
      limits: { maxCallSeconds: number; silenceSeconds?: number }
      destination?: string
      /** The pace in use, only when this call can change it: without it an app never sends `pace`. */
      pace?: Pace
    }
  /** What became of a pace the app asked for. */
  | { type: 'pace'; value: Pace; applied: boolean }
  | { type: 'phase'; name: 'connecting' | 'live' }
  | { type: 'audio'; seq: number }
  | { type: 'flush'; seq: number }
  /** The complete current line, replacing its partial text. Only on calls opened with transcripts. */
  | { type: 'transcript'; role: 'user' | 'assistant'; text: string; final: boolean }
  | { type: 'notice'; code: string }
  /** A card waits in the conversation; the app shows it, never its text here. */
  | { type: 'card'; id: string; canAllowByVoice: boolean }
  /** What became of it, only to a call opened with `cards` or `opens`: the app shows its buttons by this. */
  | { type: 'card_state'; id: string; state: CardState }
  /** Asks the iPhone about a place the person named, only in a call opened with `places`. */
  | { type: 'place'; id: string; place: string }
  /** The person said yes to all of it: the iPhone creates the automation. */
  | {
      type: 'place_create'
      id: string
      event: 'arrive' | 'leave'
      place: string
      task: string
    }
  | { type: 'ending'; reason: EndReason; inSeconds: number }
  /** The person spoke after a silence warning: the call goes on. */
  | { type: 'ending_cancelled'; reason: 'silence' }
  | { type: 'ended'; reason: EndReason }
  | { type: 'ping'; n: number }

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const placeId = (value: unknown): value is string =>
  typeof value === 'string' && /^place-\d{1,6}$/.test(value)

/** Each control's exact fields: one more, one less or one of the wrong kind is refused. */
const CONTROLS: Record<string, (fields: Record<string, unknown>) => AppMessage | undefined> = {
  mute: ({ on }) => (typeof on === 'boolean' ? { type: 'mute', on } : undefined),
  pace: ({ value }) => {
    const pace = paceOf(value)

    return pace && { type: 'pace', value: pace }
  },
  played: ({ seq, ms }) => (count(seq) && count(ms) ? { type: 'played', seq, ms } : undefined),
  hangup: () => ({ type: 'hangup' }),
  pong: ({ n }) => (count(n) ? { type: 'pong', n } : undefined),
  answer: ({ card, allow }) =>
    typeof card === 'string' && /^card-\d{1,6}$/.test(card) && typeof allow === 'boolean'
      ? { type: 'answer', card, allow }
      : undefined,
  waiting: ({ session }) =>
    session === null || (typeof session === 'string' && session && session.length <= 200)
      ? { type: 'waiting', session }
      : undefined,
  place: ({ id, state }) => {
    const known = PLACE_STATES.find((each) => each === state)

    return placeId(id) && known ? { type: 'place', id, state: known } : undefined
  },
  place_created: ({ id, ok }) =>
    placeId(id) && typeof ok === 'boolean' ? { type: 'place_created', id, ok } : undefined,
}
const FIELDS: Record<string, readonly string[]> = {
  mute: ['on'],
  pace: ['value'],
  played: ['seq', 'ms'],
  hangup: [],
  pong: ['n'],
  answer: ['card', 'allow'],
  waiting: ['session'],
  place: ['id', 'state'],
  place_created: ['id', 'ok'],
}

function bytesOf(data: unknown): Uint8Array | undefined {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)

  return undefined
}

function control(text: string): AppMessage | undefined {
  if (new TextEncoder().encode(text).byteLength > TEXT_MAX_BYTES) return undefined
  let value: unknown

  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const { type, ...fields } = value as Record<string, unknown>
  const expected =
    typeof type === 'string' && Object.hasOwn(FIELDS, type) ? FIELDS[type] : undefined
  const keys = Object.keys(fields)

  if (!expected || keys.length !== expected.length || keys.some((key) => !expected.includes(key)))
    return undefined

  return CONTROLS[type as string]?.(fields)
}

/**
 * One message from an app, or nothing when it is outside the allowlist: an unknown type, bad JSON,
 * text over 1 KB, a field too many or too few, or audio that is empty, over 8 KB or of odd length.
 */
export function parseAppMessage(data: unknown): AppMessage | undefined {
  if (typeof data === 'string') return control(data)
  const pcm = bytesOf(data)

  if (!pcm || pcm.byteLength === 0 || pcm.byteLength > FRAME_MAX_BYTES || pcm.byteLength % 2)
    return undefined

  return { type: 'audio', pcm }
}

export const serverText = (message: ServerMessage) => JSON.stringify(message)
