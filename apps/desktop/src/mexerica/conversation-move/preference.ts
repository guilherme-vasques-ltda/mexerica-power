import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const CARRY_FILES_SETTING_KEY = 'mexerica.conversationMove.carryFiles'

const listeners = new Set<() => void>()

export function readCarryFilesSetting(): boolean {
  return readLocalStorage(CARRY_FILES_SETTING_KEY) !== 'off'
}

export function setCarryFilesSetting(enabled: boolean): void {
  writeLocalStorage(CARRY_FILES_SETTING_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CARRY_FILES_SETTING_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** On unless this computer turned it off. */
export function useCarryFilesSetting(): boolean {
  return useSyncExternalStore(subscribe, readCarryFilesSetting, () => true)
}
