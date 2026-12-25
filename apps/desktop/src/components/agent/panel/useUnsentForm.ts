import { useEffect, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { holdAnswer, unsentStates } from '../../../views/inbox/unsentAnswers'

import { blankStates, clickOptions, dropsAnswer, keepWords } from './decisionFormModel'
import { useChangeNotice } from './useQuestionChange'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type { UnsentPlace } from '../../../views/inbox/unsentAnswers'
import type { DecisionQuestion, QuestionState } from './decisionFormModel'

/**
 * Where a question's form stands, and `onSubmit`, which holds the form as it is sent. It opens with
 * the answer that could not be sent, if there is one. Once the Bot changes the question, nothing is
 * picked any more and no key answers: the words typed stay in their field, without the caret, for
 * the person to read the question again and send them. An answer that had failed is let go whole.
 */
export function useUnsentForm({
  questions,
  revision,
  typeable,
  unsent,
  closesWords = false,
  onSubmit,
  onTyping,
}: {
  questions: readonly DecisionQuestion[]
  /** The revision its question is at; undefined while none is listed. */
  revision?: number
  typeable: boolean
  unsent?: UnsentPlace
  closesWords?: boolean
  onSubmit: (answer: DecisionAnswer) => void
  onTyping?: (open: boolean) => void
}) {
  // The question whose words are being dictated, by its place.
  const [dictating, setDictating] = useState<number>()
  // `first` is what it last opened with, by itself; `kept` while that is an answer that failed.
  const [form, setForm] = useState(() => {
    const kept = unsentStates(unsent)
    const first = kept ?? blankStates(questions, typeable)

    return {
      questions,
      revision,
      kept: kept && unsent?.of,
      first,
      states: first,
      opened: 0,
      lost: false,
    }
  })
  const dropped = form.kept !== undefined && unsent !== undefined && form.kept !== unsent.of

  if (dropped || (revision !== undefined && revision !== form.revision)) {
    const first =
      form.kept === undefined
        ? keepWords(form.states, form.questions, questions, typeable, dictating)
        : blankStates(questions, typeable)

    setForm({
      questions,
      revision: revision ?? form.revision,
      kept: undefined,
      first,
      states: first,
      opened: form.opened + 1,
      lost: dropsAnswer(form.states, first),
    })
  }
  const { box, changed, onAnswering } = useChangeNotice<HTMLDivElement>(form.opened, form.lost)
  const reopened = form.opened > 0 || form.kept !== undefined
  const settle = useStableCallback(() => {
    // The card's option keys rest while the words are in their field, as while they are typed.
    onTyping?.(clickOptions(questions) !== undefined && form.first[0]?.other && !closesWords)
  })

  useEffect(() => {
    if (reopened) settle()
  }, [reopened, form.opened, settle])

  return {
    box,
    changed,
    setDictating,
    asked: form.opened,
    first: form.first,
    states: form.states,
    setStates: (states: QuestionState[]) => {
      onAnswering()
      setForm((now) => ({ ...now, states }))
    },
    onSubmit: (answer: DecisionAnswer, states?: QuestionState[]) => {
      holdAnswer(unsent, states)
      onSubmit(answer)
    },
  }
}
