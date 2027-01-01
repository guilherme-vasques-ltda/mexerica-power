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
import { offerRemovedWords, tellDictationStopped } from '../../../mexerica/question-drafts/dictated'
import { reviewAfterEdit, reviewWords } from '../../../mexerica/question-drafts/review'
import { stripPhotoMarkers } from '../../../mexerica/decision-answer-files/photoText'
import { holdAnswer, sentStates, unsentStates } from '../../../views/inbox/unsentAnswers'

import {
  blankStates,
  clickOptions,
  keepWords,
  matchingPlaces,
  placesBefore,
} from './decisionFormModel'
import { useChangeNotice } from './useQuestionChange'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type { Asked } from '../../../mexerica/question-drafts/dictated'
import type { FieldReview, ReviewAction } from '../../../mexerica/question-drafts/review'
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
  carriedFiles,
  onSubmit,
  onTyping,
}: {
  questions: readonly DecisionQuestion[]
  /** The revision its question is at; undefined while none is listed. */
  revision?: number
  typeable: boolean
  unsent?: UnsentPlace
  closesWords?: boolean
  carriedFiles?: readonly number[]
  onSubmit: (answer: DecisionAnswer) => void
  onTyping?: (open: boolean) => void
}) {
  // The questions whose words are being dictated, by their slots, the latest last.
  const [takes, setTakes] = useState<readonly string[]>([])
  const dictating = takes.at(-1)
  // `first` is what it last opened with, by itself; `kept` while that is an answer that failed.
  const open = (opened: number) => {
    const kept = unsentStates(unsent)
    const current = latestDraft(unsent)
    const draft = kept ? undefined : readDraft(unsent, current)
    const first = kept ?? draft?.states ?? blankStates(questions, typeable)

    return {
      questions,
      // Each question's own mark, which its field and a recording in it keep as the Bot moves it.
      slots: questions.map((_, index) => `${String(opened)}:${String(index)}`),
      revision,
      place: unsent?.of,
      scope: unsent?.scope,
      restored: Boolean(draft && (hasAnswer(first) || draft.review?.some(Boolean))),
      review:
        (current?.place.of === unsent?.of ? current?.review : undefined) ?? ([] as FieldReview[]),
      kept: kept && unsent?.of,
      // The newest draft it has seen: another card's correction is a different one.
      draft: current?.states,
      revisedFrom: undefined as { draft: typeof current } | undefined,
      removed: [] as string[],
      first,
      states: first,
      opened,
      started: false,
    }
  }
  const [form, setForm] = useState(() => open(0))

  const changedPlace = unsent?.of !== form.place

  const started = dictating !== undefined || hasAnswer(form.states) || Boolean(carriedFiles?.length)

  // Another question, or the first time this one is listed: it opens as if it had just been drawn.
  if (form.scope !== unsent?.scope) setForm({ ...open(form.opened + 1), started })
  else if (changedPlace || (revision !== undefined && revision !== form.revision)) {
    const matching = matchingPlaces(form.questions, questions)
    const places = placesBefore(form.questions, questions, matching)
    const latest = latestDraft(unsent)
    // Already written for this version, while this card still showed the one before.
    const written = readDraft(unsent, latest)
    const elsewhere = latest && latest.states !== form.draft
    // Words corrected on another card for the version this one still had; never the older ones.
    const states = elsewhere && latest.place.of === form.place ? latest.states : form.states
    const canCarry =
      form.kept === undefined &&
      (!elsewhere || latest.place.of === form.place) &&
      (form.revision === undefined || revision === undefined || revision >= form.revision)
    const speaking = form.slots.indexOf(dictating ?? '')
    const blank = blankStates(questions, typeable)
    const first =
      written?.states ??
      (canCarry
        ? keepWords(states, form.questions, questions, typeable, speaking, matching, places)
        : blank)
    const previousReview = elsewhere && latest.place.of === form.place ? latest.review : form.review
    const review =
      written?.review ??
      places.map((from, index): FieldReview => {
        const prior = canCarry ? states[from] : undefined

        if (
          questions.length > 1 &&
          reviewWords(first[index]?.words) &&
          (matching[index] < 0 || previousReview?.[from] === 'confirm')
        )
          return 'confirm'
        if (
          prior?.words.trim() ||
          prior?.picked.length ||
          carriedFiles?.includes(index) ||
          (from >= 0 && from === speaking)
        )
          return 'notice'

        return null
      })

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
      restored: Boolean(written && (hasAnswer(first) || review.some(Boolean))),
      review,
      kept: undefined,
      draft: latest && latest.place.of !== unsent?.of ? OUTDATED : latest?.states,
      revisedFrom:
        changedPlace && !written && (canCarry || latest?.place.of === form.place)
          ? { draft: latest }
          : undefined,
      removed:
        unsent && !written && canCarry && form.questions.length > 1
          ? states.map(({ words }, index) =>
              places.includes(index) ? '' : stripPhotoMarkers(words).trim(),
            )
          : [],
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
      review: latest.review ?? [],
      kept: undefined,
    }))
    if (!latest.review?.some(Boolean)) onAnswering()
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
    offerRemovedWords(unsent, form.removed)
    if (settleRevisedDraft(unsent, form.revisedFrom, form.first, catchUp, form.review))
      setForm((now) => ({ ...now, draft: form.first, revisedFrom: undefined, removed: [] }))
  })

  useLayoutEffect(() => draftPlace(), [form.place, draftPlace])

  function setStates(states: QuestionState[], index: number, action?: ReviewAction) {
    const before = form.review[index] ?? null
    const after = reviewAfterEdit(
      before,
      action,
      form.states[index]?.words,
      states[index]?.words,
      changed,
    )
    const review = states.map((_, at) => (at === index ? after : (form.review[at] ?? null)))

    if ((before && !after) || (action !== 'earlier' && !review.some(Boolean))) onAnswering()
    if (action !== 'click') holdAnswer(unsent)
    rememberDraft(unsent, states, catchUp, states, review)
    setForm((now) => ({
      ...now,
      draft: states,
      states,
      first: action === 'click' ? states : now.first,
      restored: action === 'click' && now.restored,
      review,
      kept: action === 'click' ? now.kept : undefined,
    }))
  }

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
        review: [],
        kept: undefined,
      }))
    },
    box,
    changed,
    review: form.review,
    /** What the field of the question at `index` needs to know of it. */
    fieldOf: (index: number) => ({
      asked: {
        question: form.questions[index]?.question ?? '',
        alone: form.questions.length === 1,
        times: form.opened,
        scope: form.scope,
      },
      onDictating: (on: boolean) =>
        setTakes((now) => {
          const others = now.filter((slot) => slot !== form.slots[index])

          return on ? [...others, form.slots[index] ?? ''] : others
        }),
      onCutOff,
      onReview: () => {
        if (form.review[index]) setStates([...form.states], index, 'click')
      },
    }),
    slots: form.slots,
    takes,
    first: form.first,
    states: form.states,
    setStates,
    onSubmit: (answer: DecisionAnswer, states?: QuestionState[]) => {
      holdAnswer(unsent, states)
      rememberDraft(unsent, OUTDATED, catchUp, states, form.review)
      setForm((now) => ({ ...now, draft: OUTDATED }))
      onSubmit(answer)
    },
  }
}
