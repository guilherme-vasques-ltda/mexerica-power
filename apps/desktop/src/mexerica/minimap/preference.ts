import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const CONTENT_MINIMAP_KEY = 'mexerica.minimap.enabled'

const listeners = new Set<() => void>()

export function readContentMinimapEnabled(): boolean {
  return readLocalStorage(CONTENT_MINIMAP_KEY) !== 'off'
}

export function setContentMinimapEnabled(enabled: boolean): void {
  writeLocalStorage(CONTENT_MINIMAP_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CONTENT_MINIMAP_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** The local map switch: on unless this device turned it off. */
export function useContentMinimapEnabled(): boolean {
  return useSyncExternalStore(subscribe, readContentMinimapEnabled, () => true)
}
