import type { AppError } from '@/lib/errors'

/** Why a provider session ended, as the relay reports it; never the provider's own text. */
export type UpstreamCloseReason =
  'client' | 'provider' | 'dropped' | 'resume_failed' | 'not_resumable'

/** What a provider's live session tells the relay, the same for every provider. */
export type UpstreamEvent =
  | { type: 'audio'; pcm: Uint8Array }
  | { type: 'transcript'; speaker: 'person' | 'operator'; text: string }
  | { type: 'turn_end' }
  | { type: 'interrupted' }
  /** Gemini counts tokens; GPT-Live counts the session's billed seconds, already summed. */
  | { type: 'usage'; totalTokens?: number; seconds?: number }
  | { type: 'error'; error: AppError }
  | { type: 'closed'; reason: UpstreamCloseReason }

/** One live voice session with a provider, opened and configured once by the server. */
export type Upstream = {
  /** PCM16 LE mono at the rate the session was opened with; false when the frame was dropped. */
  sendAudio: (pcm: Uint8Array) => boolean
  /** The microphone stopped; the provider may finish what it heard. */
  endAudio: () => void
  /** Ends the session; `closed` follows with `client`. */
  close: () => void
  /** When the provider itself ends the session (GPT-Live says so); the call ends before it. */
  readonly expiresAt?: Date
}

export type UpstreamListener = (event: UpstreamEvent) => void

/** Output audio from every provider is PCM16 LE mono at this rate. */
export const UPSTREAM_OUTPUT_RATE = 24_000
