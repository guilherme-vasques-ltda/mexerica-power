// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { matchInputRequest } from '../../components/agent/panel/replyTarget'

import type { AnswerFilesPlace } from './useAnswerFiles'
import type { DecisionCardRef, ReplyQuestion } from '../../components/agent/panel/replyTarget'

export function answerFilesPlace(
  conversation: { teamId: string; sessionId: string } | null,
  card: DecisionCardRef,
  open: readonly ReplyQuestion[],
): AnswerFilesPlace | undefined {
  const request = matchInputRequest(card, open)

  if (!conversation || !request?.answerFiles || request.revision === undefined) return
  const exact = request.id === card.toolCallId || request.id === card.requestId

  // Identically worded old cards must not send files to whichever request is first.
  if (!exact && open.filter((item) => matchInputRequest(card, [item])).length !== 1) return

  return {
    teamId: conversation.teamId,
    sessionId: conversation.sessionId,
    requestId: request.id,
    revision: request.revision,
  }
}
