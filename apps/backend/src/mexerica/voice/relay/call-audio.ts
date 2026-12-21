import { RELAY_RATE } from './protocol'

import type { UpstreamEvent } from './upstream/types'

/** Audio waiting to reach the app is held up to 30 s; full for over 10 s ends the call. */
export const OUT_QUEUE_BYTES = RELAY_RATE * 2 * 30
const OUT_STUCK_MS = 10_000

export type CallAudioEvidence = {
  inputFrames: number
  outputFrames: number
  playedAcks: number
  hasPersonTranscript: boolean
}

export class CallAudio {
  readonly evidence: CallAudioEvidence = {
    inputFrames: 0,
    outputFrames: 0,
    playedAcks: 0,
    hasPersonTranscript: false,
  }

  droppedOut = 0
  private stuckSince: number | undefined
  private outputThrough = 0
  private playedThrough = 0

  fits(bytes: number, now: () => number) {
    if (bytes > OUT_QUEUE_BYTES) {
      this.droppedOut++
      this.stuckSince ??= now()

      return false
    }
    this.stuckSince = undefined

    return true
  }

  stuck(now: number) {
    return this.stuckSince !== undefined && now - this.stuckSince > OUT_STUCK_MS
  }

  sent(seq: number) {
    this.outputThrough = seq
    this.evidence.outputFrames++
  }

  played(seq: number) {
    if (seq <= this.playedThrough || seq > this.outputThrough) return
    this.playedThrough = seq
    this.evidence.playedAcks++
  }

  observed(event: UpstreamEvent) {
    if (event.type === 'transcript' && event.speaker === 'person')
      this.evidence.hasPersonTranscript ||= event.text.trim().length > 0
  }
}
