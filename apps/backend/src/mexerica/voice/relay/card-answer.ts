import { onlyByTap } from './car'
import { bareAnswer, plainNo, verdictOf } from './consent'
import { SAID, answerNote, tapNote } from './words'

import type { Said as Answer } from './ask'
import type { Card, CardReader } from './card-reader'
import type { OperatorOptions } from './operator-options'
import type { Judged } from './router'
import type { TurnLedger, Utterance } from './turns'
import type { ApprovalResult } from './words'

export type { ApprovalResult } from './words'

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
    if (onlyByTap(card.ask, options.car)) return 'tap'
    if (verdict === 'unclear' || (verdict === 'other' && card.ask.kind !== 'open')) return 'unclear'
    // Judged with something begun before the end of the reading, it may be that and no answer.
    if (said.words.some((one) => !ledger.follows(one, read.at, options.wordTimes))) return 'unclear'
  }

  // In the car the voice said that a no refuses all of it, so the Bot gets that and no other words.
  if (onlyByTap(card.ask, options.car))
    return give({ cards, options }, card, {
      verdict: 'no',
      words: plainNo(options.language),
      refused: true,
    })

  return give({ cards, options }, card, { verdict, words: said.text })
}

/**
 * Whether it is for the card, whatever the router made of it: a yes or no while one waits, and all
 * that is said to an approval asked as a question in the car, which the Bot would take for a yes.
 */
export function forCard({ cards, options }: Pick<Call, 'cards' | 'options'>, text: string) {
  const ask = cards.card?.ask
  const question = ask?.kind === 'open' && onlyByTap(ask, options.car)

  return cards.waits() && (question || bareAnswer(text) !== undefined)
}

/**
 * A button of the app, for the yes or no being read: a yes counts once all of it was read out, a no
 * at any time, and neither for anything else. Nothing when the button was for another card. What is
 * still being said or understood may be a no, which wins over a yes tapped meanwhile.
 */
export async function tapCard(
  { cards, options }: Pick<Call, 'cards' | 'options'>,
  cardId: string,
  allow: boolean,
): Promise<ApprovalResult | undefined> {
  if (allow && cards.hearing() && !(await cards.heard())) return 'tap'
  const { card } = cards

  if (!card || cardId !== card.id || card.answering || card.ask.kind !== 'yesno') return undefined
  if (allow && !card.heard) return undefined
  const word = allow ? 'yes' : 'no'

  return give({ cards, options }, card, { verdict: word, words: word })
}

async function give(
  { cards, options }: Pick<Call, 'cards' | 'options'>,
  card: Card,
  said: Answer,
): Promise<ApprovalResult> {
  card.answering = true
  // An answer that failed is told by its caller; the card then waits to be read again.
  const result = await options.chat.answer(card.ask.key, said).catch((error: unknown) => {
    card.answering = undefined
    throw error
  })

  card.answering = undefined

  if (result !== 'taken') {
    // The look that cleared it left the news to this answer.
    if (cards.card !== card) options.cardState?.(card.id, 'gone')

    return result
  }
  const done = said.verdict === 'yes' ? 'allowed' : said.verdict === 'no' ? 'denied' : 'answered'

  options.cardState?.(card.id, card.ask.kind === 'open' ? 'answered' : done)
  // A session lost meanwhile may be reading the next one already.
  if (cards.card === card) cards.answered()

  return done
}

/** What the voice is told of an answer; one that found another ask has it read again, whole. */
export async function answerSaid(
  { cards, options }: Pick<Call, 'cards' | 'options'>,
  cardId: string,
  result: ApprovalResult | undefined,
  lost: boolean,
) {
  if (!result) return undefined
  if (result === 'tap') return cards.card && options.car && tapNote(cards.card.ask, options.car)
  if (result !== 'changed') return answerNote(result, cards.card?.ask.kind === 'open')
  // The next session is read what waits, whole, as soon as it opens.
  if (lost) return undefined
  const asked = cards.card?.id === cardId

  await cards.watch(await options.chat.asks(), true)

  return asked && !cards.waits() ? SAID.gone : undefined
}
