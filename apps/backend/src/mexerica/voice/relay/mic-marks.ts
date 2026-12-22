import { RELAY_RATE } from './protocol'

import type { Clock } from './clock'

/** PCM16 mono at 24 kHz: bytes of microphone audio per ms. */
const BYTES_PER_MS = (RELAY_RATE * 2) / 1_000
/** The audio sent in the last minute or so is enough to place a word. */
const MARKS_MAX = 3_000

/** When each piece of the microphone's audio reached the server, by its place in the audio sent. */
export class MicMarks {
  private sentMs = 0
  private marks: { endMs: number; at: number }[] = []

  constructor(private readonly clock: Clock) {}

  /** Microphone audio the server passed to the provider, in order. */
  sent(bytes: number) {
    this.sentMs += bytes / BYTES_PER_MS
    this.marks.push({ endMs: this.sentMs, at: this.clock.now() })
    if (this.marks.length > MARKS_MAX) this.marks.shift()
  }

  /** When the audio at this offset reached the server, or NaN when it cannot be placed. */
  placed(offsetMs: number | undefined) {
    const first = this.marks[0]

    if (offsetMs === undefined || !first || offsetMs < first.endMs - 1_000) return Number.NaN

    return this.marks.find((mark) => mark.endMs > offsetMs)?.at ?? Number.NaN
  }
}
