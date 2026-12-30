// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import {
  forgetDraft,
  forgetOutdatedDraft,
  readDraft,
  rememberDraft,
} from '../../../mexerica/question-drafts/drafts'
import { tellDictationStopped } from '../../../mexerica/question-drafts/dictated'
import { holdAnswer, unsentStates } from '../../../views/inbox/unsentAnswers'

import { blankStates, clickOptions, keepWords, placesBefore } from './decisionFormModel'
import { useChangeNotice } from './useQuestionChange'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type { Asked } from '../../../mexerica/question-drafts/dictated'
import type { UnsentPlace } from '../../../views/inbox/unsentAnswers'
import type { DecisionQuestion, QuestionState } from './decisionFormModel'

/**
 * Where a question's form stands, and `onSubmit`, which holds the form as it is sent. It opens with
 * the answer that could not be sent, if there is one. A revision discards all saved answers and picks.
 * While the same card is open, keep only words the person is actively editing, without focus or
 * shortcut submission. They must review them again. Never transfer words across accounts or cards.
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
  // The question whose words are being dictated, by its slot.
  const [dictating, setDictating] = useState<string>()
  // `first` is what it last opened with, by itself; `kept` while that is an answer that failed.
  const [form, setForm] = useState(() => {
    const kept = unsentStates(unsent)
    const draft = kept ? undefined : readDraft(unsent)
    const first = kept ?? draft ?? blankStates(questions, typeable)

    return {
      questions,
      // Each question's own mark, which its field and a recording in it keep as the Bot moves it.
      slots: questions.map((_, index) => `0:${String(index)}`),
      revision,
      place: unsent?.of,
      scope: unsent?.scope,
      restored: Boolean(draft),
      kept: kept && unsent?.of,
      first,
      states: first,
      opened: 0,
      started: false,
    }
  })

  const changedPlace = unsent?.of !== form.place

  if (changedPlace || (revision !== undefined && revision !== form.revision)) {
    const places =
      form.scope === unsent?.scope
        ? placesBefore(form.questions, questions)
        : questions.map(() => -1)
    const first =
      form.scope === unsent?.scope && form.kept === undefined && !form.restored
        ? keepWords(
            form.states,
            form.questions,
            questions,
            typeable,
            form.slots.indexOf(dictating ?? ''),
          )
        : blankStates(questions, typeable)

    setForm({
      questions,
      slots: places.map(
        (from, index) =>
          (places.indexOf(from) === index ? form.slots[from] : undefined) ??
          `${String(form.opened + 1)}:${String(index)}`,
      ),
      revision,
      place: unsent?.of,
      scope: unsent?.scope,
      restored: false,
      kept: undefined,
      first,
      states: first,
      opened: form.opened + 1,
      started:
        dictating !== undefined ||
        form.states.some(({ picked, words }) => picked.length > 0 || words.trim() !== ''),
    })
  }
  const { box, changed, onAnswering } = useChangeNotice<HTMLDivElement>(form.opened, form.started)
  const reopened = form.opened > 0 || form.kept !== undefined || form.restored
  const settle = useStableCallback(() => {
    // The card's option keys rest while the words are in their field, as while they are typed.
    onTyping?.(clickOptions(questions) !== undefined && form.first[0]?.other && !closesWords)
  })

  useEffect(() => {
    if (reopened) settle()
  }, [reopened, form.opened, settle])

  const onCutOff = useStableCallback((asked: Asked) => {
    if (asked.scope === form.scope && asked.times !== form.opened) tellDictationStopped()
  })
  const draftPlace = useStableCallback(() => forgetOutdatedDraft(unsent))

  useEffect(() => draftPlace(), [form.place, draftPlace])

  return {
    restored: form.restored,
    discard: () => {
      forgetDraft(unsent)
      holdAnswer(unsent)
      onTyping?.(false)
      const first = blankStates(questions, typeable)

      setForm((now) => ({ ...now, states: first, first, restored: false, kept: undefined }))
    },
    box,
    changed,
    /** What the field of the question at `index` needs to know of it. */
    fieldOf: (index: number) => ({
      asked: {
        question: form.questions[index]?.question ?? '',
        alone: form.questions.length === 1,
        times: form.opened,
        scope: form.scope,
      },
      onDictating: (on: boolean) => setDictating(on ? form.slots[index] : undefined),
      onCutOff,
    }),
    slots: form.slots,
    first: form.first,
    states: form.states,
    /** `earlier` for words dictated before the last change, which are no new look at it. */
    setStates: (states: QuestionState[], earlier = false) => {
      if (!earlier) onAnswering()
      // What failed to send gives way to the correction, the one copy to come back to.
      holdAnswer(unsent)
      rememberDraft(unsent, states)
      setForm((now) => ({ ...now, states, restored: false, kept: undefined }))
    },
    onSubmit: (answer: DecisionAnswer, states?: QuestionState[]) => {
      forgetDraft(unsent)
      holdAnswer(unsent, states)
      onSubmit(answer)
    },
  }
}
