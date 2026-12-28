import { socketText } from '../../provider-socket'

import type { SaidBefore } from '../call-history'

/** GPT-Live audio is PCM16 LE mono at this rate, both ways. */
export const OPENAI_LIVE_RATE = 24_000

/** A provider message larger than this ends the call: GPT-Live's audio pieces are far smaller. */
export const OPENAI_LIVE_FRAME_MAX = 1024 * 1024
/** Events the relay reads or knowingly skips; anything else is counted and skipped too. */
export const SKIPPED = new Set([
  'info',
  'session.input_audio.muted',
  'session.input_audio.unmuted',
  'session.updated',
  'session.resumed',
  'session.paused',
  'response.event',
])

export type LiveEvent = Record<string, unknown>

/** The id of the command an answer or a refusal is about, when the provider names one. */
export const commandOf = (event: LiveEvent): unknown =>
  event.client_event_id ?? objectOf(event.error)?.client_event_id

/** A note to the voice model: said, kept in mind, or a fixed server instruction. */
export type Note = 'commentary' | 'thinking' | 'instructions'

export const objectOf = (value: unknown): LiveEvent | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as LiveEvent)
    : undefined

export function parse(data: unknown): LiveEvent | undefined {
  const text = socketText(data)

  if (text === undefined) return undefined
  if (text.length > OPENAI_LIVE_FRAME_MAX) return { oversized: true }
  try {
    return objectOf(JSON.parse(text))
  } catch {
    return undefined
  }
}

/**
 * How soon the voice says it is on a request it handed over: long enough for the server's own note
 * to arrive first and silence it, when what was said may answer a card.
 */
const ACKNOWLEDGE_MS = 300

/** The one `session.start` a call sends: fixed by the server, never stored by OpenAI. */
export const sessionStart = (options: {
  model: string
  voice: string
  instructions: string
  before?: SaidBefore[]
}) => ({
  type: 'session.start',
  session: {
    model: options.model,
    instructions: options.instructions,
    audio: {
      format: { type: 'audio/pcm', rate: OPENAI_LIVE_RATE },
      output: { voice: options.voice },
    },
    delegation: { type: 'client', acknowledgement_delay_ms: ACKNOWLEDGE_MS },
    store: false,
    ...(options.before?.length ? { input: options.before.map(historyItem) } : {}),
  },
})

const historyItem = ({ speaker, text }: SaidBefore) =>
  speaker === 'person'
    ? { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }
    : { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }

const offset = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

/** The start and end of a transcript, in ms from the session start, when the provider sends them. */
export function offsets(event: LiveEvent): { startMs?: number; endMs?: number } {
  const startMs = offset(event.start_ms)
  const endMs = offset(event.end_ms)

  return {
    ...(startMs === undefined ? {} : { startMs }),
    ...(endMs === undefined ? {} : { endMs }),
  }
}
