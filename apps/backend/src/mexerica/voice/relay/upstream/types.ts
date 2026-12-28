import type { Redacted } from '../redact'
import type { HandOver } from '../router'
import type { AppError } from '@/lib/errors'

/** Why a provider session ended, as the relay reports it; never the provider's own text. */
export type UpstreamCloseReason =
  | 'client'
  | 'provider'
  | 'dropped'
  | 'expired'
  /** The connection was lost and opening another session did not work. */
  | 'lost'

/** What a provider's live session tells the relay, the same for every provider. */
export type UpstreamEvent =
  | { type: 'audio'; pcm: Uint8Array }
  /** Times are the provider's offsets in the session, in ms, when it gives them (GPT-Live). */
  | {
      type: 'transcript'
      speaker: 'person' | 'operator'
      text: string
      startMs?: number
      endMs?: number
    }
  /**
   * The voice model hands a request to the server: GPT-Live's client delegation, or a function
   * Gemini called, which names the action. No text in it,
   * but for an automation by place.
   */
  | { type: 'delegation'; id: string; client: boolean; action?: HandOver }
  /** The provider took a note the server sent, by the id the server gave it. */
  | { type: 'appended'; clientEventId: string }
  /** The provider took, or refused, an instruction given with `adjust`; the call goes on. */
  | { type: 'adjusted'; clientEventId: string; applied: boolean }
  | { type: 'turn_end' }
  | { type: 'interrupted' }
  /** Gemini counts tokens; GPT-Live counts the session's billed seconds, already summed. */
  | { type: 'usage'; totalTokens?: number; seconds?: number }
  | { type: 'error'; error: AppError }
  /** The provider will end its connection soon (Gemini's `goAway`); nothing reconnects. */
  | { type: 'going'; inSeconds: number }
  /** The connection was lost and another session is opening; nothing can be sent until `resumed`. */
  | { type: 'reopening' }
  /** A new session took over: it knows the call's text, and its times start from zero. */
  | { type: 'resumed' }
  | { type: 'closed'; reason: UpstreamCloseReason }

/** One live voice session with a provider, opened and configured once by the server. */
export type Upstream = {
  /** PCM16 LE mono at the rate the session was opened with; false when the frame was dropped. */
  sendAudio: (pcm: Uint8Array) => boolean
  /** The microphone stopped; the provider may finish what it heard. */
  endAudio: () => void
  /** Ends the session; `closed` follows with `client`. */
  close: () => void
  /**
   * Gives the voice model a note: `commentary` to be said, `thinking` to keep in mind. Answers the
   * id the provider confirms it with, or nothing when the provider takes no notes.
   */
  tell?: (
    text: Redacted,
    how: 'commentary' | 'thinking',
    delegationId: string | null,
  ) => string | undefined
  /** Asks the voice model to say a fixed server sentence; never anyone's words. */
  instruct?: (text: Redacted) => void
  /**
   * Changes how the voice speaks from now on, without cutting it: answers the id `adjusted` comes
   * with. Absent when the provider cannot.
   */
  adjust?: (text: Redacted) => string | undefined
  /** When the provider itself ends the session (GPT-Live says so); the call ends before it. */
  readonly expiresAt?: Date
}

export type UpstreamListener = (event: UpstreamEvent) => void

/** Output audio from every provider is PCM16 LE mono at this rate. */
export const UPSTREAM_OUTPUT_RATE = 24_000

/** Sees every provider event, with the last audio number, the audio the app played and sent. */
export type CallWatch = {
  upstream: (event: UpstreamEvent, seq: number) => void
  played: (seq: number) => void
  /** Bytes of microphone audio that reached the provider, in order. */
  sent: (bytes: number, pcm?: Uint8Array) => void
  /** Every second of a live call, from the server's clock. */
  tick?: () => void
}
