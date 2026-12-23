import { bareAnswer } from './consent'
import { wordsOf } from './heard-words'
import { SAID } from './words'

import type { CardReader } from './card-reader'
import type { Clock } from './clock'
import type { Redacted } from './redact'
import type { TurnLedger, Utterance } from './turns'

/** After a lost session is replaced, the same request said within this long may be a mere repetition. */
export const AGAIN_MS = 45_000
/** The question whether to do it once more waits this long for its answer. */
export const ANSWER_MS = 30_000

/**
 * The voice asks the person to say again what a lost session may have cut, and they may say a
 * request the Bot already has. Said again that soon, in the same words, it goes a second time only
 * once they say yes to it; said any later, it is a new request as any other.
 */
export class Again {
  private readonly taken: string[] = []
  private backAt = -Infinity
  /** What was held back, and when the person was asked about it. */
  private asked: { text: string; at: number } | undefined

  constructor(private readonly clock: Clock) {}

  /** The new session is open. */
  back() {
    this.backAt = this.clock.now()
    this.asked = undefined
  }

  /** The Bot has it. */
  took(text: string) {
    this.taken.push(key(text))
  }

  /**
   * What to say instead of sending it, or nothing when it is a request of its own. While a card
   * waits nothing is asked: a yes would be for the card.
   */
  hold(text: string, { endedAt }: Utterance, card: boolean): Redacted | undefined {
    this.asked = undefined
    if (endedAt - this.backAt > AGAIN_MS || !this.taken.includes(key(text))) return
    if (card) return SAID.againCard
    this.asked = { text, at: this.clock.now() }

    return SAID.again
  }

  /** Whether this is their plain yes or no to that question, while it is still fresh. */
  answers({ text, echo, endedAt }: Utterance) {
    if (this.asked && endedAt - this.asked.at > ANSWER_MS) this.asked = undefined

    return this.asked !== undefined && !echo && bareAnswer(text) !== undefined
  }

  /**
   * What their answer sends, or what the voice says of it. A yes counts once the voice finished
   * asking. A card read whole takes the answer; one that was not is never refused by this no.
   */
  settle(utterance: Utterance, cards: CardReader, ledger: TurnLedger, wordTimes?: false) {
    const no = bareAnswer(utterance.text) === 'deny'

    if (!this.answers(utterance) || !this.asked || (cards.card && !no)) return
    const { asked } = this

    this.asked = undefined
    if (cards.readWhole()) return
    if (ledger.dataAt > asked.at && !cards.card) return { say: SAID.whichOne }
    if (no) return { say: SAID.notAgain }
    const askedBy = ledger.saidSince(asked.at)

    if (askedBy !== undefined && ledger.follows(utterance, askedBy, wordTimes))
      return { send: asked.text }
    this.asked = { ...asked, at: this.clock.now() }

    return { say: SAID.again }
  }
}

const key = (text: string) => wordsOf(text).join(' ')
