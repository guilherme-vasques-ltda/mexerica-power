import { fixedText } from './redact'

import type { EndReason, ServerMessage } from './protocol'
import type { Redacted } from './redact'
import type { CallWatch, UpstreamCloseReason, UpstreamEvent } from './upstream/types'

/**
 * How a call ends on the server's own clock when nobody ends it: silence, said out loud before it
 * happens, and a goodbye that waits for its own sentence to play. The call ceiling and the other
 * cuts stay in `call.ts` and always apply.
 */

/** The silence warning comes this long before the call ends. */
export const SILENCE_WARN_SECONDS = 10
/** No new operator audio for this long, or audio the app never played back, is quiet again. */
const AUDIO_GAP_MS = 1_000
const AUDIO_HELD_MS = 30_000
/** A microphone this loud in the last second holds the warning back; it never resets the clock. */
const LOUD_PEAK = 1_000
const LOUD_MS = 1_000
/** A goodbye waits up to this long for its sentence to play, and at least this long for it to start. */
const GOODBYE_MAX_MS = 5_000
const GOODBYE_MIN_MS = 1_500
const GOODBYE_POLL_MS = 200

const WHY: Partial<Record<EndReason, string>> = {
  silence: 'nobody spoke for a while; speaking now keeps the call going',
  limit: 'it reached the longest a call may last; they can call again',
  server: 'the server is restarting; they can call again in a moment',
  connection:
    "the voice provider's connection reaches its own time limit, about 10 minutes; they can call again",
}

/** The fixed sentence the voice model is asked to say when a call will end; never anyone's words. */
export function warning(reason: EndReason, inSeconds: number): Redacted | undefined {
  const why = WHY[reason]

  return why
    ? fixedText(
        `Say now, in one short sentence in the language of the call, that the call ends in about ${inSeconds} seconds because ${why}.`,
      )
    : undefined
}

/** How a provider's error and its session's close end the call. */
export const FAILURES: Record<string, EndReason | undefined> = {
  voice_provider_limited: 'busy',
  voice_key_invalid: 'key',
}
export const CLOSED: Record<UpstreamCloseReason, EndReason | undefined> = {
  client: 'provider',
  provider: undefined,
  dropped: 'dropped',
  expired: 'connection',
  lost: 'lost',
}

export type SilenceOptions = {
  /** Silence before the call ends, the warning included. */
  seconds: number
  now: () => number
  /** Whether a request of this call is still open or the Bot is working on one. */
  busy: () => boolean
  warn: (inSeconds: number) => void
  /** The person spoke after the warning. */
  cancel: () => void
  end: () => void
}

/**
 * Counts only while nobody talks and nothing is pending: the person is quiet, the operator is not
 * talking (until the app played its last audio) and no request of this call is open. A muted
 * microphone counts as silence. Only the person's words with text reset it; noise does not.
 */
export class SilenceClock implements CallWatch {
  private quietSince: number
  private warnedAt: number | undefined
  private seq = 0
  private playedSeq = 0
  private audioAt = -Infinity
  private loudAt = -Infinity

  constructor(private readonly options: SilenceOptions) {
    this.quietSince = options.now()
  }

  upstream(event: UpstreamEvent, seq: number) {
    if (event.type === 'transcript' && event.speaker === 'person' && event.text.trim()) this.heard()
    // Whoever spoke while the session was reopening was not heard: the silence starts again.
    else if (event.type === 'resumed') this.heard()
    else if (event.type === 'audio') {
      this.seq = seq
      this.audioAt = this.options.now()
    }
  }

  played(seq: number) {
    this.playedSeq = Math.max(this.playedSeq, seq)
  }

  /** Microphone audio is not speech; a loud one only delays the warning. */
  sent(_bytes: number, pcm?: Uint8Array) {
    if (pcm && peak(pcm) >= LOUD_PEAK) this.loudAt = this.options.now()
  }

  private heard() {
    this.quietSince = this.options.now()
    if (this.warnedAt === undefined) return
    this.warnedAt = undefined
    this.options.cancel()
  }

  private talking(now: number) {
    return (
      now - this.audioAt < AUDIO_GAP_MS ||
      (this.playedSeq < this.seq && now - this.audioAt < AUDIO_HELD_MS)
    )
  }

  /** Every second, from the call's clock. */
  tick() {
    const now = this.options.now()

    if (this.warnedAt !== undefined) {
      if (now - this.warnedAt >= SILENCE_WARN_SECONDS * 1_000) this.options.end()
    } else if (this.options.busy() || this.talking(now)) this.quietSince = now
    else if (
      now - this.quietSince >= (this.options.seconds - SILENCE_WARN_SECONDS) * 1_000 &&
      now - this.loudAt >= LOUD_MS
    ) {
      this.warnedAt = now
      this.options.warn(SILENCE_WARN_SECONDS)
    }
  }
}

/** The highest sample of 16-bit little-endian PCM. */
function peak(pcm: Uint8Array) {
  const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let top = 0

  for (let at = 0; at + 1 < pcm.byteLength; at += 2)
    top = Math.max(top, Math.abs(samples.getInt16(at, true)))

  return top
}

/** The silence clock of one call, told to the app and to the voice model through the call. */
export function silenceFor(
  seconds: number,
  call: () =>
    { send: (message: ServerMessage) => void; end: (reason: EndReason) => void } | undefined,
  busy: () => boolean,
  now: () => number = Date.now,
) {
  return new SilenceClock({
    seconds,
    now,
    busy,
    warn: (inSeconds) => call()?.send({ type: 'ending', reason: 'silence', inSeconds }),
    cancel: () => call()?.send({ type: 'ending_cancelled', reason: 'silence' }),
    end: () => call()?.end('silence'),
  })
}

/** Every watch sees every event, in order. */
export const watchAll = (...watches: CallWatch[]): CallWatch => ({
  upstream: (event, seq) => {
    for (const watch of watches) watch.upstream(event, seq)
  },
  played: (seq) => {
    for (const watch of watches) watch.played(seq)
  },
  sent: (bytes, pcm) => {
    for (const watch of watches) watch.sent(bytes, pcm)
  },
  tick: () => {
    for (const watch of watches) watch.tick?.()
  },
})

/**
 * Ends the call once the goodbye sentence played: after it started and stopped, or the longest
 * wait, whichever comes first.
 */
export function afterGoodbye(
  clock: { now: () => number; after: (ms: number, run: () => void) => () => void },
  voice: { talking: () => boolean },
  end: () => void,
) {
  const from = clock.now()
  const poll = () => {
    const waited = clock.now() - from

    if (waited >= GOODBYE_MAX_MS || (waited >= GOODBYE_MIN_MS && !voice.talking())) end()
    else clock.after(GOODBYE_POLL_MS, poll)
  }

  clock.after(GOODBYE_POLL_MS, poll)
}

/** Runs again this long after each run is over, on the call's clock; the returned stop ends it. */
export function repeating(
  clock: { after: (ms: number, run: () => void) => () => void },
  ms: number,
  run: () => Promise<void>,
) {
  let over = false
  let cancel = () => {}
  const wait = () => {
    cancel = clock.after(ms, () => {
      void run()
        .catch(() => undefined)
        .finally(() => {
          if (!over) wait()
        })
    })
  }

  wait()

  return () => {
    over = true
    cancel()
  }
}

/** A turn a call started that takes this long is told as still running, then again at each repeat. */
export const WORKING_FIRST_MS = 20_000
export const WORKING_REPEAT_MS = 60_000

/** Calls `tell` while a turn runs, on the call's clock; the returned stop ends it. */
export function whileWorking(
  clock: { after: (ms: number, run: () => void) => () => void },
  tell: () => void,
) {
  let cancel = () => {}
  const wait = (ms: number) => {
    cancel = clock.after(ms, () => {
      tell()
      wait(WORKING_REPEAT_MS)
    })
  }

  wait(WORKING_FIRST_MS)

  return () => {
    cancel()
  }
}
