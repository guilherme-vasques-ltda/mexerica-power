// Local preference for the clone buttons in a project's card on this computer (MEP-1383).
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../../app/localStorage.ts'

export const KEY = 'mexerica.projectClone'

const listeners = new Set<() => void>()

export function projectCloneEnabled(): boolean {
  return readLocalStorage(KEY) !== '0'
}

export function setProjectCloneEnabled(enabled: boolean): void {
  writeLocalStorage(KEY, enabled ? '1' : '0')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

export function useProjectCloneEnabled(): boolean {
  return useSyncExternalStore(subscribe, projectCloneEnabled, () => true)
}

export function resetProjectClonePreference(): void {
  try {
    if (typeof window !== 'undefined') localStorage.removeItem(KEY)
  } catch {
    // Storage is unavailable.
  }
  for (const listener of listeners) listener()
}
