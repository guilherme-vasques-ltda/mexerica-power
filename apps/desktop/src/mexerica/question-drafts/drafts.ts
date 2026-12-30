// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'

import type { QuestionState } from '../../components/agent/panel/decisionFormModel.ts'
import type { UnsentPlace } from '../../views/inbox/unsentAnswers.ts'

const limit = 24
const drafts = new Map<string, { place: UnsentPlace; states: QuestionState[] }>()
let owner: string | undefined

function scopedDrafts() {
  const next = accountScoped('')
  const left = accountLeft()

  if (left || owner !== next) drafts.clear()
  owner = next

  return left ? undefined : drafts
}

export const hasAnswer = (states: readonly QuestionState[]) =>
  states.some((answer) => answer.picked.length > 0 || answer.words.trim() !== '')

export function readDraft(place?: UnsentPlace): QuestionState[] | undefined {
  const store = scopedDrafts()
  const held = place && store?.get(place.scope)

  return held?.place.of === place?.of ? held?.states : undefined
}

/**
 * These snapshots live only in this window. A new edit never changes another card's snapshot. One
 * emptied stays as empty, so a card kept off screen does not come back with the older answer.
 */
export function rememberDraft(place: UnsentPlace | undefined, states: QuestionState[]) {
  const store = scopedDrafts()

  if (!store || !place) return
  store.delete(place.scope)
  store.set(place.scope, { place, states })
  if (store.size > limit) {
    const oldest = store.keys().next().value

    if (oldest !== undefined) store.delete(oldest)
  }
}

export function forgetDraft(place?: UnsentPlace) {
  if (place) scopedDrafts()?.delete(place.scope)
}

export function forgetDraftsFor(requestId: string) {
  const store = scopedDrafts()

  if (!store) return
  for (const [key, held] of store) if (held.place.id === requestId) store.delete(key)
}

export function forgetOutdatedDraft(place?: UnsentPlace) {
  if (!place) return
  const store = scopedDrafts()
  const held = store?.get(place.scope)

  if (held && held.place.of !== place.of) store?.delete(place.scope)
}
