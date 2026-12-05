import { matchInputRequest } from '../../components/agent/panel/replyTarget'

import type { DecisionCardRef, ReplyQuestion } from '../../components/agent/panel/replyTarget'

/**
 * The open request this card asked, stricter than a plain question: a card that knows its request
 * id matches only it, so a card whose request was answered never stands for a newer one; one that
 * does not matches only when a single open request asks the same.
 */
export function openRequest<Q extends ReplyQuestion>(
  card: DecisionCardRef,
  questions: readonly Q[],
) {
  const byId = questions.find((open) => open.id === card.toolCallId || open.id === card.requestId)

  if (byId || card.requestId) return byId
  const same = questions.filter((open) => matchInputRequest(card, [open]))

  return same.length === 1 ? same[0] : undefined
}
