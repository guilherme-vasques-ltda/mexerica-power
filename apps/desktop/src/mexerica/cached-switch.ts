import { useSyncExternalStore } from 'react'

/** A device switch, on unless this device saved "0"; without storage it lasts until the app closes. */
export function cachedSwitch(key: string) {
  const listeners = new Set<() => void>()
  let cache: boolean | undefined
  const read = () => {
    if (cache !== undefined) return cache
    try {
      cache = localStorage.getItem(key) !== '0'
    } catch {
      cache = true
    }

    return cache
  }
  const set = (enabled: boolean) => {
    cache = enabled
    try {
      localStorage.setItem(key, enabled ? '1' : '0')
    } catch {
      // Without storage the choice lasts until the app closes.
    }
    for (const listener of listeners) listener()
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  }
  const useSwitch = () => useSyncExternalStore(subscribe, read, read)
  /** Forgets what was read, so a test starts from storage again. */
  const reset = () => {
    cache = undefined
  }

  return { read, set, use: useSwitch, reset }
}
