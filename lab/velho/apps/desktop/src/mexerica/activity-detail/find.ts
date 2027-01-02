import { useSyncExternalStore } from 'react'

let findQuery = ''

const listeners = new Set<() => void>()

/** While the in-conversation find bar has a query, hidden activity shows so matches are found. */
export function setActivityFindQuery(query: string): void {
  const next = query.trim()

  if (next === findQuery) return
  findQuery = next
  for (const listener of listeners) listener()
}

export function isActivityFindActive(): boolean {
  return findQuery.length > 0
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useActivityFindActive(): boolean {
  return useSyncExternalStore(subscribe, isActivityFindActive, () => false)
}
