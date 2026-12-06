/** The relay's own socket protocol with the apps, the same for every provider (version 1). */
export const RELAY_PROTOCOL = 1
export const RELAY_AUDIO = 'pcm16-24k'
/** PCM16 LE mono at 24 kHz, both ways. */
export const RELAY_RATE = 24_000
export const FRAME_MAX_BYTES = 8192
export const TEXT_MAX_BYTES = 1024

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

/** What an app may send: audio as binary frames and these few controls, nothing else. */
export type AppMessage =
  | { type: 'audio'; pcm: Uint8Array }
  | { type: 'mute'; on: boolean }
  | { type: 'played'; seq: number; ms: number }
  | { type: 'hangup' }
  | { type: 'pong'; n: number }

export type ServerMessage =
  | { type: 'ready'; protocol: number; audio: string; limits: { maxCallSeconds: number } }
  | { type: 'phase'; name: 'connecting' | 'live' }
  | { type: 'audio'; seq: number }
  | { type: 'flush'; seq: number }
  | { type: 'notice'; code: string }
  /** A card waits in the conversation; the app shows it, never its text here. */
  | { type: 'card'; id: string; canAllowByVoice: boolean }
  | { type: 'ending'; reason: EndReason; inSeconds: number }
  | { type: 'ended'; reason: EndReason }
  | { type: 'ping'; n: number }

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** Each control's exact fields: one more, one less or one of the wrong kind is refused. */
const CONTROLS: Record<string, (fields: Record<string, unknown>) => AppMessage | undefined> = {
  mute: ({ on }) => (typeof on === 'boolean' ? { type: 'mute', on } : undefined),
  played: ({ seq, ms }) => (count(seq) && count(ms) ? { type: 'played', seq, ms } : undefined),
  hangup: () => ({ type: 'hangup' }),
  pong: ({ n }) => (count(n) ? { type: 'pong', n } : undefined),
}
const FIELDS: Record<string, readonly string[]> = {
  mute: ['on'],
  played: ['seq', 'ms'],
  hangup: [],
  pong: ['n'],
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
