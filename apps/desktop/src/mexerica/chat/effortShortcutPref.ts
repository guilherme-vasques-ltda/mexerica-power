// Whether the effort shortcuts work on this computer; on unless turned off.
import { useSyncExternalStore } from 'react'

export const EFFORT_SHORTCUTS_KEY = 'mexerica.effortShortcuts'

const listeners = new Set<() => void>()
let cache: boolean | undefined

export function readEffortShortcutsEnabled(): boolean {
  if (cache !== undefined) return cache
  try {
    cache = localStorage.getItem(EFFORT_SHORTCUTS_KEY) !== '0'
  } catch {
    cache = true
  }

  return cache
}

export function setEffortShortcutsEnabled(enabled: boolean): void {
  cache = enabled
  try {
    localStorage.setItem(EFFORT_SHORTCUTS_KEY, enabled ? '1' : '0')
  } catch {
    // Without storage the choice lasts until the app closes.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useEffortShortcutsEnabled(): boolean {
  return useSyncExternalStore(subscribe, readEffortShortcutsEnabled, readEffortShortcutsEnabled)
}

/** Forgets what was read, so a test starts from storage again. */
export function resetEffortShortcutsForTest(): void {
  cache = undefined
}
