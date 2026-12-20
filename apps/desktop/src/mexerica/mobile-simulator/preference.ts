import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const MOBILE_SIMULATOR_KEY = 'mexerica.mobileSimulator'

const listeners = new Set<() => void>()

export function readMobileSimulatorEnabled(): boolean {
  return readLocalStorage(MOBILE_SIMULATOR_KEY) !== 'off'
}

export function setMobileSimulatorEnabled(enabled: boolean): void {
  writeLocalStorage(MOBILE_SIMULATOR_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MOBILE_SIMULATOR_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** The local switch: the Mobile simulator menu entry is on unless this device turned it off. */
export function useMobileSimulatorEnabled(): boolean {
  return useSyncExternalStore(subscribe, readMobileSimulatorEnabled, () => true)
}
