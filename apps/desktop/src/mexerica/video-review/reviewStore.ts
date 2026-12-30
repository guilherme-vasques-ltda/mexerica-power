import { useSyncExternalStore } from 'react'

import { accountScoped } from '../../app/accountStorage'
import { t } from '../../i18n'

import type { Edit } from './ReviewEditor'
import type { Note } from './reviewNotes'

type Review = {
  notes: readonly Note[]
  edit?: Edit
  expanded: boolean
  /** Every plan a comment was started on, as JSON: its place is the version number people see. */
  versions: readonly string[]
}

// Unsent comments live here, in this window's memory only, so closing the viewer or a studio step
// keeps them. An account change reloads the window, which empties it.
const reviews = new Map<string, Review>()
const listeners = new Set<() => void>()
const empty: Review = { notes: [], expanded: false, versions: [] }

const readReview = (key: string) => reviews.get(key) ?? empty

/** One review per account, conversation and video. */
export const reviewKey = (scope: string, video: string) =>
  accountScoped(JSON.stringify([scope, video]))

export function changeReview(key: string, change: (review: Review) => Review) {
  const next = change(readReview(key))

  if (next.notes.length || next.edit || next.expanded || next.versions.length)
    reviews.set(key, next)
  else reviews.delete(key)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const useReview = (key: string) => useSyncExternalStore(subscribe, () => readReview(key))

/** A plan keeps its number while its content is the same; a new one opens only after a comment. */
export function versionLabel(key: string, plan: object) {
  const { versions } = readReview(key)
  const index = versions.indexOf(JSON.stringify(plan))

  return `${t('Version')} ${String((index === -1 ? versions.length : index) + 1)}`
}
