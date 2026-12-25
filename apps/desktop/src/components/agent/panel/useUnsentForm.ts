import { useEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { holdAnswer, unsentStates } from '../../../views/inbox/unsentAnswers'

import { blankStates, clickOptions, keepWords } from './decisionFormModel'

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
  const box = useRef<HTMLDivElement>(null)
  // `first` is what it last opened with, by itself; `kept` while that is an answer that failed.
  const [form, setForm] = useState(() => {
    const kept = unsentStates(unsent)
    const first = kept ?? blankStates(questions, typeable)

    return { questions, revision, kept: kept && unsent?.of, first, states: first, opened: 0 }
  })
  const dropped = form.kept !== undefined && unsent !== undefined && form.kept !== unsent.of

  if (dropped || (revision !== undefined && revision !== form.revision)) {
    const first =
      form.kept === undefined
        ? keepWords(form.states, form.questions, questions, typeable)
        : blankStates(questions, typeable)

    setForm({
      questions,
      revision: revision ?? form.revision,
      kept: undefined,
      first,
      states: first,
      opened: form.opened + 1,
    })
  }
  const reopened = form.opened > 0 || form.kept !== undefined
  const settle = useStableCallback(() => {
    // The card's option keys rest while the words are in their field, as while they are typed.
    onTyping?.(clickOptions(questions) !== undefined && form.first[0]?.other && !closesWords)
    const active = document.activeElement

    if (active instanceof HTMLElement && box.current?.contains(active)) active.blur()
  })

  useEffect(() => {
    if (reopened) settle()
  }, [reopened, form.opened, settle])

  return {
    box,
    asked: form.opened,
    first: form.first,
    states: form.states,
    setStates: (states: QuestionState[]) => setForm((now) => ({ ...now, states })),
    onSubmit: (answer: DecisionAnswer, states?: QuestionState[]) => {
      holdAnswer(unsent, states)
      onSubmit(answer)
    },
  }
}
