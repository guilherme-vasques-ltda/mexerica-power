// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../../app/localStorage.ts'

export const KEY = 'mexerica.worktreePublish'

const listeners = new Set<() => void>()

export function publishEnabled(): boolean {
  return readLocalStorage(KEY) !== '0'
}

export function setPublishEnabled(enabled: boolean): void {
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

export function usePublishEnabled(): boolean {
  return useSyncExternalStore(subscribe, publishEnabled, () => true)
}

export function resetPublishPreference(): void {
  try {
    if (typeof window !== 'undefined') localStorage.removeItem(KEY)
  } catch {
    // Storage is unavailable.
  }
  for (const listener of listeners) listener()
}
