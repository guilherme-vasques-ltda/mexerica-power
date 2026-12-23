import { bareAnswer } from './consent'
import { wordsOf } from './heard-words'
import { SAID } from './words'

import type { Clock } from './clock'
import type { Redacted } from './redact'
import type { TurnLedger, Utterance } from './turns'

/** After a lost session is replaced, the same request said within this long may be a mere repetition. */
export const AGAIN_MS = 45_000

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

  /** Whether this is their plain yes or no to that question. */
  answers({ text, echo }: Utterance) {
    return this.asked !== undefined && !echo && bareAnswer(text) !== undefined
  }

  /** What their answer sends, or what the voice says of it; one begun before the question is asked again. */
  settle(utterance: Utterance, ledger: TurnLedger, wordTimes?: false) {
    const { asked } = this

    if (!asked || !this.answers(utterance)) return
    const no = bareAnswer(utterance.text) === 'deny'

    if (!no && !ledger.follows(utterance, asked.at, wordTimes)) {
      asked.at = this.clock.now()

      return { say: SAID.again }
    }
    this.asked = undefined

    return no ? { say: SAID.notAgain } : { send: asked.text }
  }
}

const key = (text: string) => wordsOf(text).join(' ')
