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
  /** How far the provider's clock ran past the audio: it goes on when the network held some back. */
  private aheadMs = 0

  constructor(private readonly clock: Clock) {}

  /** A new provider session counts the audio from zero. */
  restart() {
    this.sentMs = 0
    this.marks = []
    this.aheadMs = 0
  }

  /** Microphone audio the server passed to the provider, in order. */
  sent(bytes: number) {
    this.sentMs += bytes / BYTES_PER_MS
    this.marks.push({ endMs: this.sentMs, at: this.clock.now() })
    if (this.marks.length > MARKS_MAX) this.marks.shift()
  }

  /** When the audio from one offset to another reached the server, or NaN where it cannot be placed. */
  placed(startMs: number | undefined, endMs: number | undefined) {
    if (endMs !== undefined && this.marks.length > 0)
      this.aheadMs = Math.max(this.aheadMs, endMs - this.sentMs)

    return { from: this.at(startMs), to: this.at(endMs) }
  }

  private at(offsetMs: number | undefined) {
    const first = this.marks[0]
    const sentMs = (offsetMs ?? Number.NaN) - this.aheadMs

    if (!first || Number.isNaN(sentMs) || sentMs < first.endMs - 1_000) return Number.NaN

    return (this.marks.find((mark) => mark.endMs > sentMs) ?? this.marks.at(-1))?.at ?? Number.NaN
  }
}
