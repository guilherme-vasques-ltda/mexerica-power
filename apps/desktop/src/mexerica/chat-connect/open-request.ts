import { matchInputRequest } from '../../components/agent/panel/replyTarget'

import type { DecisionCardRef, ReplyQuestion } from '../../components/agent/panel/replyTarget'

/**
 * The open request this card asked, stricter than a plain question: a card that knows its request
 * id matches only it, so a card whose request was answered never stands for a newer one; one that
 * does not matches the request named by its call id, else a single open request asking the same.
 */
export function openRequest<Q extends ReplyQuestion>(
  card: DecisionCardRef,
  questions: readonly Q[],
) {
  if (card.requestId) return questions.find((open) => open.id === card.requestId)
  const byCall = questions.find((open) => open.id === card.toolCallId)

  if (byCall) return byCall
  const same = questions.filter((open) => matchInputRequest(card, [open]))

  return same.length === 1 ? same[0] : undefined
}
