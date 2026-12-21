import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

/** A device switch saved in local storage: on unless this device turned it off. */
export function localSwitch(key: string) {
  const listeners = new Set<() => void>()
  const read = () => readLocalStorage(key) !== 'off'
  const set = (enabled: boolean) => {
    writeLocalStorage(key, enabled ? 'on' : 'off')
    for (const listener of listeners) listener()
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === key) listener()
    }

    if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

    return () => {
      listeners.delete(listener)
      if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
    }
  }
  const useSwitch = () => useSyncExternalStore(subscribe, read, () => true)

  return { read, set, use: useSwitch }
}
