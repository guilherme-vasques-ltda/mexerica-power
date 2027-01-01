import type { Pace } from '../voice-tuning'
import type { CallAudio } from './call-audio'
import type { AppMessage, AppSocket, CallSummary, EndReason } from './protocol'
import type { CallWatch, Upstream, UpstreamListener } from './upstream/types'

/** How long before a restart cuts a live call the app hears of it. */
export const CALL_NOTICE_SECONDS = 5

export type RelayCallOptions = {
  socket: AppSocket
  transcripts?: true
  destination?: string
  maxCallSeconds: number
  /** Silence before the call ends, told to the app in \`ready\`. */
  silenceSeconds?: number
  /** The pace the voice starts with, when the provider takes one. */
  pace?: Pace
  /** Opens the provider session; its events come to `onEvent`. */
  connect: (onEvent: UpstreamListener, signal: AbortSignal) => Promise<Upstream>
  /** How a failure to open ends the call: `key`, `busy` or `provider`. */
  failed: (error: unknown) => Promise<EndReason>
  stop?: () => void
  /** Once, when the call is over on both sides. */
  onEnd: (summary: CallSummary, audio: CallAudio['evidence']) => void
  shuttingDown: () => boolean
  /** A button for the yes or no being read; without it the app may not send one. */
  answer?: (card: string, allow: boolean) => void
  /** Opens what waits in another conversation; without it the app may not ask for it. */
  waiting?: (session: string | null) => void
  /** What the iPhone answers about an automation by place; without it the app may not send it. */
  place?: (message: Extract<AppMessage, { type: 'place' | 'place_created' }>) => boolean
  /** Whether consent, the account and the sign-in still hold; false or a failure ends the call. */
  allowed?: () => Promise<boolean>
  watch?: CallWatch
  now?: () => number
}

/** Leave a minute before the provider's own expiry for the call to end cleanly. */
export function callSeconds(maximum: number, now: number, expiresAt?: Date) {
  const remaining = expiresAt ? (expiresAt.getTime() - now) / 1000 - 60 : Infinity

  return Math.max(0, Math.floor(Math.min(maximum, remaining)))
}

/** What only some calls may send, handed to whoever takes it; false where this call has nobody. */
export function passOn(
  { answer, waiting, place }: RelayCallOptions,
  message: Extract<AppMessage, { type: 'answer' | 'waiting' | 'place' | 'place_created' }>,
) {
  if (message.type === 'answer') answer?.(message.card, message.allow)
  else if (message.type === 'waiting') waiting?.(message.session)
  else return place?.(message) ?? false

  return Boolean(message.type === 'answer' ? answer : waiting)
}
