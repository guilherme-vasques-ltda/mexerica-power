// The transcript fields a message may carry, apart from the inbox so both sides share them.
import type { SealedValue } from './session-crypto'

export const TRANSCRIPT_STATES = ['pending', 'done', 'quota', 'too_long', 'failed', 'off'] as const
export type TranscriptState = (typeof TRANSCRIPT_STATES)[number]

/** The media of a message, without its bytes: what the bot is told even with no transcript. */
export type MessageMedia = { type: 'audio' | 'video' | 'image' | 'document'; seconds: number }

/** Stored beside `sealed`; the text opens only as the transcript of this very message. */
export type TranscriptField = {
  state: TranscriptState
  language?: string
  sealed?: SealedValue
  /** The claim of the queue record that wrote it; a worker with an older claim cannot overwrite. */
  fence?: number
  at: Date
}
