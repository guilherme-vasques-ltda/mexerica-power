import { fixedText } from './redact'
import { ASK_PREFIX } from './words'

import type { Redacted } from './redact'
import type { TurnLedger } from './turns'

/**
 * The one message for the Bot that was read to the person and waits for their yes. The text is
 * kept here when it is read and never changes: what is sent is what was kept. A new request
 * replaces it, and taking it empties it, so one yes sends one message once.
 */
export class AskedSend {
  private asked: { id: string; text: Redacted } | undefined
  private count = 0

  constructor(private readonly ledger: TurnLedger) {}

  /** Keeps `text` and has it read; `say` answers the id the provider confirms the note with. */
  keep(text: Redacted, say: (note: Redacted) => string | undefined) {
    const id = `send-${++this.count}`

    this.ledger.forget()
    this.ledger.told()
    const eventId = say(fixedText(`${ASK_PREFIX}${text}`))

    this.asked = eventId ? { id, text } : undefined
    if (eventId) this.ledger.announce(id, eventId, [text])
  }

  /**
   * Takes the kept message, if any: its text and when its reading ended, or `unheard` when the
   * operator did not say it whole to the end or something else was said since.
   */
  take(): { text: Redacted; at: number } | 'unheard' | undefined {
    const asked = this.asked
    const announced = this.ledger.announcedCard()

    if (!asked) return undefined
    this.asked = undefined
    this.ledger.forget()

    return announced?.cardId === asked.id ? { text: asked.text, at: announced.at } : 'unheard'
  }
}
