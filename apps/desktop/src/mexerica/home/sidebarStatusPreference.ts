import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const SIDEBAR_STATUS_COUNTERS_KEY = 'mexerica.sidebar.statusCounters'

const listeners = new Set<() => void>()

export function readSidebarStatusCounters(): boolean {
  return readLocalStorage(SIDEBAR_STATUS_COUNTERS_KEY) !== 'off'
}

export function setSidebarStatusCounters(enabled: boolean): void {
  writeLocalStorage(SIDEBAR_STATUS_COUNTERS_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_STATUS_COUNTERS_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** The local switch: counters in the sidebar are on unless this device turned them off. */
export function useSidebarStatusCounters(): boolean {
  return useSyncExternalStore(subscribe, readSidebarStatusCounters, () => true)
}
