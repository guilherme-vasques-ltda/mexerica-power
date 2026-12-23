import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const WHERE_YOU_LEFT_OFF_KEY = 'mexerica.whereYouLeftOff.shown'

const listeners = new Set<() => void>()

export function readWhereYouLeftOff(): boolean {
  return readLocalStorage(WHERE_YOU_LEFT_OFF_KEY) !== 'off'
}

export function setWhereYouLeftOff(enabled: boolean): void {
  writeLocalStorage(WHERE_YOU_LEFT_OFF_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === WHERE_YOU_LEFT_OFF_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** The local switch: the card is on unless this device turned it off. */
export function useWhereYouLeftOffOn(): boolean {
  return useSyncExternalStore(subscribe, readWhereYouLeftOff, () => true)
}
