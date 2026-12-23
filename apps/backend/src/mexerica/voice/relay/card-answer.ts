import { verdictOf } from './consent'

import type { CardReader } from './card-reader'
import type { OperatorOptions } from './operator-options'
import type { Judged } from './router'
import type { TurnLedger, Utterance } from './turns'
import type { ApprovalResult } from './words'

/** What the person said in answer, and the utterances it is made of. */
export type Said = { text: string; words: Utterance[] }

type Call = { cards: CardReader; ledger: TurnLedger; options: OperatorOptions }

/** Every rule of a voice answer, then the one wait announced, answered by its id. */
export async function answerCard(
  { cards, ledger, options }: Call,
  cardId: string,
  utterance: Utterance,
  said: Said,
  judged?: Judged,
): Promise<ApprovalResult> {
  const { card } = cards

  if (!card || cardId !== card.id) return 'changed'
  const verdict = verdictOf(utterance.text, options.language, judged)

  // Nothing has to be heard to the end to be refused.
  if (verdict !== 'no' || utterance.echo) {
    const read = cards.readWhole()

    if (!read || !ledger.follows(utterance, read.at, options.wordTimes)) return 'changed'
    if (verdict === 'unclear' || (verdict === 'other' && card.ask.kind !== 'open')) return 'unclear'
    // Judged with something begun before the end of the reading, it may be that and no answer.
    if (said.words.some((one) => !ledger.follows(one, read.at, options.wordTimes))) return 'unclear'
  }
  const result = await options.chat.answer(card.ask.key, { verdict, words: said.text })

  if (result !== 'taken') return result
  // A session lost meanwhile may be reading the next one already.
  if (cards.card === card) cards.answered()

  return verdict === 'yes' ? 'allowed' : verdict === 'no' ? 'denied' : 'answered'
}
