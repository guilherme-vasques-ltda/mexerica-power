import { useCallback } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'

import { cardReplyId } from './replyTarget'

import type { ConnectCardContextValue } from './connectCardContext'
import type { PanelViewCtx } from './ctx'
import type { ReplyQuestion } from './replyTarget'

/**
 * How a card sends a line: the line stays with its own conversation. False when nothing was sent.
 */
export function useCardSend(
  sessionId: string,
  questions: readonly ReplyQuestion[] | undefined,
  sendInActive: PanelViewCtx['sendInActive'],
): ConnectCardContextValue['send'] {
  const sendFrom = useStableCallback((from: string, text: string, questionId?: string) =>
    from === sessionId ? sendInActive(text, [], undefined, questionId) : false,
  )

  return useCallback(
    (text, card) => sendFrom(sessionId, text, card && cardReplyId(card, questions)),
    [questions, sendFrom, sessionId],
  )
}
