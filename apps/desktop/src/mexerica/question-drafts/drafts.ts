// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'

import { dropKeptAnswers, keepAnswer, keptChanges, keptSnapshot, onKeptElsewhere } from './kept.ts'
import { reviewWords } from './review.ts'

import type { FieldReview } from './review.ts'
import type { QuestionState } from '../../components/agent/panel/decisionFormModel.ts'
import type { UnsentPlace } from '../../views/inbox/unsentAnswers.ts'

const limit = 24

type Draft = { place: UnsentPlace; states: QuestionState[]; review?: FieldReview[] }
const drafts = new Map<string, Draft>()
let owner: string | undefined

// The conversation and the Inbox may both have the question open, one of them off screen.
const listeners = new Set<() => void>()

export function subscribeDrafts(listener: () => void) {
  const stop = onKeptElsewhere(listener)

  listeners.add(listener)

  return () => {
    listeners.delete(listener)
    stop()
  }
}

/** In the place of a draft sent, or whose question changed: nothing to restore, yet newer than any other. */
export const OUTDATED: QuestionState[] = []

function scopedDrafts() {
  const next = accountScoped('')
  const left = accountLeft()
  const entered = owner !== next

  if (left || entered) drafts.clear()
  owner = next
  if (left) return undefined
  for (const [scope, kept] of keptChanges('words', entered)) {
    const held = drafts.get(scope)
    const draft = readKeptDraft(kept)

    if (draft) drafts.set(scope, draft)
    else if (held) drafts.set(scope, { place: held.place, states: OUTDATED })
  }

  return drafts
}

const isText = (value: unknown) => typeof value === 'string'

/** Whether what was kept still reads as a draft. */
function readKeptDraft(kept: unknown): Draft | undefined {
  const { place, states, review } = (kept ?? {}) as {
    place?: Partial<UnsentPlace>
    states?: (Partial<QuestionState> | null)[]
    review?: unknown
  }

  if (
    place &&
    [place.id, place.of, place.scope].every(isText) &&
    Array.isArray(states) &&
    states.every(
      (state) =>
        isText(state?.words) &&
        typeof state?.other === 'boolean' &&
        Array.isArray(state.picked) &&
        state.picked.every(isText),
    )
  ) {
    const answers = states as QuestionState[]
    const checked = answers.map((state, index): FieldReview => {
      const value: unknown = Array.isArray(review) ? review[index] : undefined

      if (value === 'notice' || value === 'confirm') return value
      if (review === true && reviewWords(state.words))
        return answers.length > 1 ? 'confirm' : 'notice'

      return null
    })

    return { place: place as UnsentPlace, states: answers, review: checked }
  }
}

export const hasAnswer = (states: readonly QuestionState[]) =>
  states.some((answer) => answer.picked.length > 0 || answer.words.trim() !== '')

/** The newest draft of the question, whichever version it was written for. */
export function latestDraft(place?: UnsentPlace) {
  return place && scopedDrafts()?.get(place.scope)
}

export function readDraft(place?: UnsentPlace, held = latestDraft(place)) {
  return held?.place.of === place?.of && held?.states !== OUTDATED ? held : undefined
}

/**
 * The answer as it stands, for the question's other card and, on disk, for the next opening. A new
 * edit never changes another question's draft. One emptied stays as empty, so a card kept off screen
 * does not come back with the older answer.
 */
export function rememberDraft(
  place: UnsentPlace | undefined,
  states: QuestionState[],
  /** The card that wrote it, which already shows it. */
  own?: () => void,
  /** What the next opening gets: an answer on its way is kept until the server takes it. */
  next = states,
  review: FieldReview[] = [],
) {
  if (!place) return
  const held = latestDraft(place)

  if (
    place.revision !== undefined &&
    held?.place.revision !== undefined &&
    held.place.revision > place.revision
  )
    return
  putDraft({ place, states, review }, own)
  keepAnswer(
    'words',
    place.scope,
    review.some(Boolean) || hasAnswer(next) ? { place, states: next, review } : undefined,
  )
}

function putDraft(draft: Draft, own?: () => void) {
  const store = scopedDrafts()
  const { scope } = draft.place

  if (!store) return
  store.delete(scope)
  store.set(scope, draft)
  if (store.size > limit) {
    const oldest = store.keys().next().value

    if (oldest !== undefined) store.delete(oldest)
  }
  for (const listener of listeners) if (listener !== own) listener()
}

export function forgetDraftsFor(requestId: string) {
  const store = scopedDrafts()

  dropKeptAnswers('words', (place) => place.id === requestId)

  if (!store) return
  for (const [key, held] of store) if (held.place.id === requestId) store.delete(key)
}

export function settleRevisedDraft(
  place: UnsentPlace | undefined,
  from: { draft: Draft | undefined } | undefined,
  states: QuestionState[],
  own: () => void,
  review: FieldReview[],
) {
  const held = latestDraft(place)

  if (!place || held?.place.of === place.of) return false
  if (!keptSnapshot()) {
    if (held) putDraft({ place, states: OUTDATED })

    return false
  }
  if (!from || from.draft !== held) return false
  rememberDraft(place, states, own, states, review)

  return true
}
