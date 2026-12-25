import { useEffect, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { holdAnswer, unsentStates } from '../../../views/inbox/unsentAnswers'

import { clickOptions } from './decisionFormModel'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type { UnsentPlace } from '../../../views/inbox/unsentAnswers'
import type { DecisionQuestion, QuestionState } from './decisionFormModel'

/**
 * What a question's form opens with when its answer could not be sent, and `onSubmit`, which
 * holds the form as it is sent. Once the question changes, `key` does too: the form starts over, empty.
 */
export function useUnsentForm(
  questions: readonly DecisionQuestion[],
  unsent: UnsentPlace | undefined,
  onSubmit: (answer: DecisionAnswer) => void,
  onTyping: ((open: boolean) => void) | undefined,
) {
  const [opened] = useState(() => ({ of: unsent?.of, states: unsentStates(unsent) }))
  const kept = opened.of === unsent?.of ? opened.states : undefined
  const wordsOpen = clickOptions(questions) !== undefined && kept?.[0]?.other === true
  const typing = useStableCallback((open: boolean) => onTyping?.(open))

  // The card's option keys rest while the words are back in their field, as while they are typed.
  useEffect(() => {
    if (opened.states) typing(wordsOpen)
  }, [opened, typing, wordsOpen])

  return {
    key: kept === opened.states ? 'asked' : 'changed',
    kept,
    onSubmit: (answer: DecisionAnswer, states?: QuestionState[]) => {
      holdAnswer(unsent, states)
      onSubmit(answer)
    },
  }
}
