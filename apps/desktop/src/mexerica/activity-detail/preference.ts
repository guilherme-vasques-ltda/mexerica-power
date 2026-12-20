import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const ACTIVITY_DETAIL_KEY = 'mexerica.activityDetail'

export type ActivityDetailLevel = 'everything' | 'hide-successful' | 'hide-technical' | 'zen'

export const DEFAULT_ACTIVITY_DETAIL_LEVEL: ActivityDetailLevel = 'everything'

export const ACTIVITY_DETAIL_LEVELS: readonly ActivityDetailLevel[] = [
  'everything',
  'hide-successful',
  'hide-technical',
  'zen',
]

const listeners = new Set<() => void>()

export function isActivityDetailLevel(value: unknown): value is ActivityDetailLevel {
  return typeof value === 'string' && ACTIVITY_DETAIL_LEVELS.includes(value as ActivityDetailLevel)
}

export function readActivityDetailLevel(): ActivityDetailLevel {
  const saved = readLocalStorage(ACTIVITY_DETAIL_KEY)

  return isActivityDetailLevel(saved) ? saved : DEFAULT_ACTIVITY_DETAIL_LEVEL
}

export function setActivityDetailLevel(level: ActivityDetailLevel): void {
  writeLocalStorage(ACTIVITY_DETAIL_KEY, level)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === ACTIVITY_DETAIL_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** How much technical activity this device shows in conversations. */
export function useActivityDetailLevel(): ActivityDetailLevel {
  return useSyncExternalStore(
    subscribe,
    readActivityDetailLevel,
    () => DEFAULT_ACTIVITY_DETAIL_LEVEL,
  )
}
