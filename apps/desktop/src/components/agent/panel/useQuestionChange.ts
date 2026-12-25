import { useState } from 'react'

import { matchInputRequest } from './replyTarget'

import type { ConnectCardContextValue } from './connectCardContext'
import type { DecisionCardRef } from './replyTarget'

/** Runs `onChange` as it draws once the Bot changed the question a card shows, never as the question closes. */
export function useQuestionChange(
  ctx: ConnectCardContextValue | null,
  card: DecisionCardRef,
  onChange: () => void,
) {
  const revision = matchInputRequest(card, ctx?.openQuestions ?? [])?.revision
  const [seen, setSeen] = useState(revision)

  if (revision === undefined || revision === seen) return
  setSeen(revision)
  onChange()
}
