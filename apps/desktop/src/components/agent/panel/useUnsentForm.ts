// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import {
  forgetOutdatedDraft,
  hasAnswer,
  latestDraft,
  OUTDATED,
  readDraft,
  rememberDraft,
} from '../../../mexerica/question-drafts/drafts'
import { holdAnswer, sentStates, unsentStates } from '../../../views/inbox/unsentAnswers'

import { blankStates, clickOptions, keepWords } from './decisionFormModel'
import { useChangeNotice } from './useQuestionChange'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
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
  // The question whose words are being dictated, by its place.
  const [dictating, setDictating] = useState<number>()
  // `first` is what it last opened with, by itself; `kept` while that is an answer that failed.
  const [form, setForm] = useState(() => {
    const kept = unsentStates(unsent)
    const draft = kept ? undefined : readDraft(unsent)
    const first = kept ?? draft ?? blankStates(questions, typeable)

    return {
      questions,
      revision,
      place: unsent?.of,
      scope: unsent?.scope,
      restored: Boolean(draft && hasAnswer(draft)),
      kept: kept && unsent?.of,
      // The newest draft it has seen: another card's correction is a different one.
      draft: latestDraft(unsent)?.states,
      first,
      states: first,
      opened: 0,
      started: false,
    }
  })

  const changedPlace = unsent?.of !== form.place

  if (changedPlace || (revision !== undefined && revision !== form.revision)) {
    const latest = form.scope === unsent?.scope ? latestDraft(unsent) : undefined
    const elsewhere = latest && latest.states !== form.draft
    // Words corrected on another card for the version this one still had; never the older ones.
    const states = elsewhere && latest.place.of === form.place ? latest.states : form.states
    const first =
      form.scope === unsent?.scope &&
      form.kept === undefined &&
      !form.restored &&
      (!elsewhere || latest.place.of === form.place)
        ? keepWords(states, form.questions, questions, typeable, dictating)
        : blankStates(questions, typeable)

    setForm({
      questions,
      revision,
      place: unsent?.of,
      scope: unsent?.scope,
      restored: false,
      kept: undefined,
      draft: latest && latest.place.of !== unsent?.of ? OUTDATED : latest?.states,
      first,
      states: first,
      opened: form.opened + 1,
      started: hasAnswer(form.states),
    })
  }
  // A kept conversation shows again: the answer may have changed in the Inbox meanwhile.
  const catchUp = useStableCallback(() => {
    const sent = sentStates(unsent)
    const states = sent ?? readDraft(unsent)

    if (!states || states === form.states) return
    setForm((now) => ({
      ...now,
      draft: states,
      states,
      first: states,
      restored: !sent && hasAnswer(states),
      kept: unsentStates(unsent) && unsent?.of,
    }))
    onTyping?.(clickOptions(questions) !== undefined && states[0]?.other && !closesWords)
  })

  const shown = useRef(false)

  useLayoutEffect(() => {
    if (shown.current) catchUp()
    shown.current = true
  }, [catchUp])
  const { box, changed, onAnswering } = useChangeNotice<HTMLDivElement>(form.opened, form.started)
  const reopened = form.opened > 0 || form.kept !== undefined || form.restored
  const settle = useStableCallback(() => {
    // The card's option keys rest while the words are in their field, as while they are typed.
    onTyping?.(clickOptions(questions) !== undefined && form.first[0]?.other && !closesWords)
  })

  useEffect(() => {
    if (reopened) settle()
  }, [reopened, form.opened, settle])

  const draftPlace = useStableCallback(() => forgetOutdatedDraft(unsent))

  useEffect(() => draftPlace(), [form.place, draftPlace])

  return {
    restored: form.restored,
    discard: () => {
      const first = blankStates(questions, typeable)

      rememberDraft(unsent, first)
      holdAnswer(unsent)
      onTyping?.(false)
      setForm((now) => ({
        ...now,
        draft: first,
        states: first,
        first,
        restored: false,
        kept: undefined,
      }))
    },
    box,
    changed,
    setDictating,
    asked: form.opened,
    first: form.first,
    states: form.states,
    setStates: (states: QuestionState[]) => {
      onAnswering()
      // What failed to send gives way to the correction, the one copy to come back to.
      holdAnswer(unsent)
      rememberDraft(unsent, states)
      setForm((now) => ({ ...now, draft: states, states, restored: false, kept: undefined }))
    },
    onSubmit: (answer: DecisionAnswer, states?: QuestionState[]) => {
      rememberDraft(unsent, OUTDATED)
      setForm((now) => ({ ...now, draft: OUTDATED }))
      holdAnswer(unsent, states)
      onSubmit(answer)
    },
  }
}
