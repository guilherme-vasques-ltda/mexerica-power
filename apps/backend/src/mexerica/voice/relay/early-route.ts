import { forProvider } from './redact'

import type { Proposal, Router } from './router'
import type { Unsent } from './said'
import type { TurnLedger, Utterance } from './turns'

/** False when the router failed. */
type Routed = Promise<Proposal | null | false>

/**
 * The router asked while the server still waits for the end of what is being said: the voice model
 * has handed it over, so it is most likely whole. The answer counts only for those exact words;
 * with one more or one less it is dropped, and the router is asked again.
 */
export class EarlyRoute {
  private asked: { words: string[]; proposal: Routed } | undefined

  constructor(
    private readonly router: Router,
    private readonly ledger: TurnLedger,
    private readonly unsent: Unsent,
  ) {}

  /** Asks about what is being said now, if anything is. */
  ask(now: number) {
    if (!this.ledger.listening()) return
    const words = this.unsent.soFar(this.ledger.unsettled, now)
    const proposal = Promise.all(words.map((text) => forProvider(text, 'request')))
      .then((said) => this.router({ said, card: null }))
      .catch(() => false as const)

    this.asked = { words, proposal }
  }

  /** What it answered to these words, once, and only while no card is announced. */
  take(words: Utterance[], card: string | null): Routed | undefined {
    const { asked } = this

    this.asked = undefined

    return !card &&
      asked?.words.length === words.length &&
      asked.words.every((text, at) => text === words[at]?.text)
      ? asked.proposal
      : undefined
  }
}
