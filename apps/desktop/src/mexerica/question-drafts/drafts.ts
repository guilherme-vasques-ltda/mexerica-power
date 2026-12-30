// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'

import type { QuestionState } from '../../components/agent/panel/decisionFormModel.ts'
import type { UnsentPlace } from '../../views/inbox/unsentAnswers.ts'

const limit = 24
const drafts = new Map<string, { place: UnsentPlace; states: QuestionState[] }>()
let owner: string | undefined

// The conversation and the Inbox may both have the question open, one of them off screen.
const listeners = new Set<() => void>()

export function subscribeDrafts(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/** In the place of a draft sent, or whose question changed: nothing to restore, yet newer than any other. */
export const OUTDATED: QuestionState[] = []

function scopedDrafts() {
  const next = accountScoped('')
  const left = accountLeft()

  if (left || owner !== next) drafts.clear()
  owner = next

  return left ? undefined : drafts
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
 * These snapshots live only in this window. A new edit never changes another card's snapshot. One
 * emptied stays as empty, so a card kept off screen does not come back with the older answer.
 */
export function rememberDraft(
  place: UnsentPlace | undefined,
  states: QuestionState[],
  /** The card that wrote it, which already shows it. */
  own?: () => void,
) {
  const store = scopedDrafts()

  if (!store || !place) return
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

  if (!store) return
  for (const [key, held] of store) if (held.place.id === requestId) store.delete(key)
}

export function forgetOutdatedDraft(place?: UnsentPlace) {
  const held = latestDraft(place)

  if (place && held && held.place.of !== place.of) rememberDraft(place, OUTDATED)
}
