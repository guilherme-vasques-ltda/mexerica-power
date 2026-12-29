import { redactSecretsSync } from '@/lib/secrets/scan'

import { OUT_QUEUE_BYTES } from './call-audio'

import type { AppSocket, ServerMessage } from './protocol'
import type { UpstreamEvent } from './upstream/types'

type Snapshot = Extract<ServerMessage, { type: 'transcript' }>

/** Bound the one line held in memory. Leave the socket's queue to audio on a slow link. */
const MAX_CHARS = 4_000
const IDLE_MS = 2_500

/** Only speech deltas from this call. No tool calls, chat messages or internal notes. */
export class CallTranscripts {
  private text = ''
  private role: Snapshot['role'] = 'user'
  private lastAt = 0

  constructor(
    private readonly socket: AppSocket,
    private readonly send: (snapshot: Snapshot) => void,
  ) {}

  observe(event: UpstreamEvent, now: () => number) {
    if (event.type === 'transcript') {
      const role = event.speaker === 'person' ? 'user' : 'assistant'

      if (!event.text || event.text.length > MAX_CHARS) return
      if (role !== this.role || this.text.length + event.text.length > MAX_CHARS) this.finish()
      this.role = role
      this.text += event.text
      this.lastAt = now()
      this.publish(false)
    } else if (
      event.type === 'turn_end' ||
      event.type === 'interrupted' ||
      event.type === 'reopening' ||
      event.type === 'closed'
    ) {
      this.finish()
    }
  }

  /** GPT-Live can pause between two utterances without a turn marker. */
  tick(now: number) {
    if (this.text && now - this.lastAt >= IDLE_MS) this.finish()
  }

  finish() {
    this.publish(true)
    this.text = ''
  }

  private publish(final: boolean) {
    if (!this.text || this.socket.bufferedAmount() >= OUT_QUEUE_BYTES / 2) return
    // Scan the whole utterance each time, since a token may span provider events.
    const text = redactSecretsSync(this.text).trim()

    if (text) this.send({ type: 'transcript', role: this.role, text, final })
  }
}
