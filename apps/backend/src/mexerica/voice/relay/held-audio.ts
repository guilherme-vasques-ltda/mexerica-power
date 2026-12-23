import { RELAY_RATE } from './protocol'

/** What the person says while the provider session reopens is kept up to this much, the latest. */
export const HELD_BYTES = RELAY_RATE * 2 * 5

/** Microphone audio waiting for a new provider session, in order; it never leaves memory. */
export class HeldAudio {
  private frames: Uint8Array[] | undefined
  private bytes = 0

  get waiting() {
    return this.frames !== undefined
  }

  start() {
    this.frames ??= []
  }

  /** Answers how many frames had to go to make room. */
  keep(pcm: Uint8Array) {
    if (!this.frames) return 0
    let gone = 0

    this.frames.push(pcm)
    this.bytes += pcm.byteLength
    while (this.bytes > HELD_BYTES) {
      this.bytes -= this.frames.shift()?.byteLength ?? this.bytes
      gone++
    }

    return gone
  }

  release() {
    const frames = this.frames ?? []

    this.frames = undefined
    this.bytes = 0

    return frames
  }
}
