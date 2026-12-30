// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'

import { dropKeptAnswers, keepAnswer, keptChanges, onKeptElsewhere } from './kept.ts'

import type { QuestionState } from '../../components/agent/panel/decisionFormModel.ts'
import type { UnsentPlace } from '../../views/inbox/unsentAnswers.ts'

const limit = 24
const drafts = new Map<string, { place: UnsentPlace; states: QuestionState[] }>()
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

    if (isDraft(kept)) drafts.set(scope, kept)
    else if (held) drafts.set(scope, { ...held, states: OUTDATED })
  }

  return drafts
}

const isText = (value: unknown) => typeof value === 'string'

/** Whether what was kept still reads as a draft. */
function isDraft(kept: unknown): kept is { place: UnsentPlace; states: QuestionState[] } {
  const { place, states } = (kept ?? {}) as {
    place?: Partial<UnsentPlace>
    states?: (Partial<QuestionState> | null)[]
  }

  return (
    [place?.id, place?.of, place?.scope].every(isText) &&
    Array.isArray(states) &&
    states.every(
      (state) =>
        isText(state?.words) &&
        typeof state?.other === 'boolean' &&
        Array.isArray(state.picked) &&
        state.picked.every(isText),
    )
  )
}

export const hasAnswer = (states: readonly QuestionState[]) =>
  states.some((answer) => answer.picked.length > 0 || answer.words.trim() !== '')

/** The newest draft of the question, whichever version it was written for. */
export function latestDraft(place?: UnsentPlace) {
  return place && scopedDrafts()?.get(place.scope)
}

export function readDraft(place?: UnsentPlace): QuestionState[] | undefined {
  const held = latestDraft(place)

  return held?.place.of === place?.of && held?.states !== OUTDATED ? held?.states : undefined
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
) {
  if (!place) return
  putDraft(place, states, own)
  keepAnswer('words', place.scope, hasAnswer(next) ? { place, states: next } : undefined)
}

function putDraft(place: UnsentPlace, states: QuestionState[], own?: () => void) {
  const store = scopedDrafts()

  if (!store) return
  store.delete(place.scope)
  store.set(place.scope, { place, states })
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

/**
 * Only in memory: a card may still show the version before the one the draft was written for. On disk
 * it waits under its own version, which no other restores.
 */
export function forgetOutdatedDraft(place?: UnsentPlace) {
  const held = latestDraft(place)

  if (place && held && held.place.of !== place.of) putDraft(place, OUTDATED)
}
