import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

/** A device switch saved in local storage: `initial` until this device changes it. */
export function localSwitch(key: string, initial = true) {
  const listeners = new Set<() => void>()
  const read = () => (initial ? readLocalStorage(key) !== 'off' : readLocalStorage(key) === 'on')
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
  const useSwitch = () => useSyncExternalStore(subscribe, read, () => initial)

  return { read, set, use: useSwitch }
}
