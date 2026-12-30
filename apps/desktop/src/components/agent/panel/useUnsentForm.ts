// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import {
  hasAnswer,
  latestDraft,
  OUTDATED,
  readDraft,
  rememberDraft,
  settleRevisedDraft,
  subscribeDrafts,
} from '../../../mexerica/question-drafts/drafts'
import { offerSpoken, tellDictationStopped } from '../../../mexerica/question-drafts/dictated'
import { stripPhotoMarkers } from '../../../mexerica/decision-answer-files/photoText'
import { holdAnswer, sentStates, unsentStates } from '../../../views/inbox/unsentAnswers'

import {
  blankStates,
  clickOptions,
  keepWords,
  placesBefore,
  reorderedFrom,
} from './decisionFormModel'
import { useChangeNotice } from './useQuestionChange'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type { Asked } from '../../../mexerica/question-drafts/dictated'
import type { UnsentPlace } from '../../../views/inbox/unsentAnswers'
import type { DecisionQuestion, QuestionState } from './decisionFormModel'

/**
 * Where a question's form stands, and `onSubmit`, which holds the form as it is sent. It opens with
 * the latest answer, including one that could not be sent. If the card changes while open, keep
 * what it can still show as a draft to review. Never carry answers across accounts or requests.
 */
export function useUnsentForm({
  questions,
  revision,
  typeable,
  unsent,
  closesWords = false,
  carriedFiles = false,
  onSubmit,
  onTyping,
}: {
  questions: readonly DecisionQuestion[]
  /** The revision its question is at; undefined while none is listed. */
  revision?: number
  typeable: boolean
  unsent?: UnsentPlace
  closesWords?: boolean
  carriedFiles?: boolean
  onSubmit: (answer: DecisionAnswer) => void
  onTyping?: (open: boolean) => void
}) {
  // The question whose words are being dictated, by its slot.
  const [dictating, setDictating] = useState<string>()
  // `first` is what it last opened with, by itself; `kept` while that is an answer that failed.
  const open = (opened: number) => {
    const kept = unsentStates(unsent)
    const draft = kept ? undefined : readDraft(unsent)
    const first = kept ?? draft ?? blankStates(questions, typeable)
    const current = latestDraft(unsent)

    return {
      questions,
      // Each question's own mark, which its field and a recording in it keep as the Bot moves it.
      slots: questions.map((_, index) => `${String(opened)}:${String(index)}`),
      revision,
      place: unsent?.of,
      scope: unsent?.scope,
      restored: Boolean(draft && (hasAnswer(draft) || current?.review)),
      review: Boolean(draft && current?.review),
      kept: kept && unsent?.of,
      // The newest draft it has seen: another card's correction is a different one.
      draft: current?.states,
      revisedFrom: undefined as { draft: typeof current } | undefined,
      removed: '',
      first,
      states: first,
      opened,
      started: false,
    }
  }
  const [form, setForm] = useState(() => open(0))

  const changedPlace = unsent?.of !== form.place

  const started = dictating !== undefined || hasAnswer(form.states) || carriedFiles

  // Another question, or the first time this one is listed: it opens as if it had just been drawn.
  if (form.scope !== unsent?.scope) setForm({ ...open(form.opened + 1), started })
  else if (changedPlace || (revision !== undefined && revision !== form.revision)) {
    const places = placesBefore(form.questions, questions)
    const latest = latestDraft(unsent)
    // Already written for this version, while this card still showed the one before.
    const written = readDraft(unsent)
    const elsewhere = latest && latest.states !== form.draft
    // Words corrected on another card for the version this one still had; never the older ones.
    const states = elsewhere && latest.place.of === form.place ? latest.states : form.states
    const order = reorderedFrom(form.questions, questions)
    const canCarry =
      form.kept === undefined &&
      (!elsewhere || latest.place.of === form.place) &&
      (form.revision === undefined || revision === undefined || revision >= form.revision)
    const blank = blankStates(questions, typeable)
    const first =
      written ??
      (canCarry
        ? keepWords(
            states,
            form.questions,
            questions,
            typeable,
            form.slots.indexOf(dictating ?? ''),
            order !== undefined,
          )
        : blank)
    const review = written
      ? Boolean(latest?.review)
      : canCarry && (form.review || hasAnswer(states) || carriedFiles)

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
      restored: Boolean(written && (hasAnswer(written) || latest?.review)),
      review,
      kept: undefined,
      draft: latest && latest.place.of !== unsent?.of ? OUTDATED : latest?.states,
      revisedFrom:
        changedPlace && !written && (canCarry || latest?.place.of === form.place)
          ? { draft: latest }
          : undefined,
      removed:
        unsent && !written && canCarry && form.questions.length > 1
          ? states
              .flatMap(({ words }, index) =>
                places.includes(index) ? [] : [stripPhotoMarkers(words).trim()],
              )
              .filter(Boolean)
              .join('\n\n')
          : '',
      first,
      states: first,
      opened: form.opened + 1,
      started: !written && started,
    })
  }
  const { box, changed, onAnswering } = useChangeNotice<HTMLDivElement>(form.opened, form.started)
  // The answer changed in this question's other card.
  const catchUp = useStableCallback(() => {
    const latest = latestDraft(unsent)

    if (!latest || latest.states === form.draft || latest.place.of !== unsent?.of) return
    const states = latest.states === OUTDATED ? sentStates(unsent) : latest.states

    if (!states) return
    setForm((now) => ({
      ...now,
      draft: latest.states,
      states,
      first: states,
      restored: false,
      review: Boolean(latest.review),
      kept: undefined,
    }))
    if (!latest.review) onAnswering()
    onTyping?.(clickOptions(questions) !== undefined && states[0]?.other && !closesWords)
  })

  useLayoutEffect(() => {
    catchUp()

    return subscribeDrafts(catchUp)
  }, [catchUp])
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
  const draftPlace = useStableCallback(() => {
    if (form.removed) offerSpoken(form.removed)
    if (settleRevisedDraft(unsent, form.revisedFrom, form.first, catchUp, form.review))
      setForm((now) => ({ ...now, draft: form.first, revisedFrom: undefined, removed: '' }))
  })

  useLayoutEffect(() => draftPlace(), [form.place, draftPlace])

  return {
    restored: form.restored,
    discard: () => {
      const first = blankStates(questions, typeable)

      holdAnswer(unsent)
      rememberDraft(unsent, first, catchUp)
      onAnswering()
      onTyping?.(false)
      setForm((now) => ({
        ...now,
        draft: first,
        states: first,
        first,
        restored: false,
        review: false,
        kept: undefined,
      }))
    },
    box,
    changed: changed || form.review,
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
      const review = earlier && (changed || form.review)

      rememberDraft(unsent, states, catchUp, states, review)
      setForm((now) => ({
        ...now,
        draft: states,
        states,
        restored: false,
        review,
        kept: undefined,
      }))
    },
    onSubmit: (answer: DecisionAnswer, states?: QuestionState[]) => {
      holdAnswer(unsent, states)
      rememberDraft(unsent, OUTDATED, catchUp, states)
      setForm((now) => ({ ...now, draft: OUTDATED }))
      onSubmit(answer)
    },
  }
}
