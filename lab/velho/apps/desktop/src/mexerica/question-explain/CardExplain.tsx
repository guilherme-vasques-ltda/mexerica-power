import { useContext } from 'react'

import {
  CardConversationContext,
  ConnectCardContext,
} from '../../components/agent/panel/connectCardContext'
import { matchInputRequest } from '../../components/agent/panel/replyTarget'

import { QuestionExplain } from './QuestionExplain'

import type { DecisionCardRef } from '../../components/agent/panel/replyTarget'

/** "I don't understand" on a question card in a conversation, from the open request the card asked. */
export function CardExplain({ card }: { card: DecisionCardRef }) {
  const ctx = useContext(ConnectCardContext)
  const teamId = useContext(CardConversationContext)?.teamId
  const { explain } = ctx ?? {}

  if (!explain) return null

  return (
    <QuestionExplain
      explain={matchInputRequest(card, ctx?.openQuestions ?? [])?.explain}
      onAsk={() => explain(card)}
      teamId={teamId}
    />
  )
}
