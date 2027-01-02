import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const WAITING_TIPS_KEY = 'mexerica.waitingTips'
export const DISMISSED_TIPS_KEY = 'mexerica.waitingTips.dismissed'

const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('storage', listener)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export const readWaitingTipsEnabled = () => readLocalStorage(WAITING_TIPS_KEY) !== 'off'

export function setWaitingTipsEnabled(enabled: boolean): void {
  writeLocalStorage(WAITING_TIPS_KEY, enabled ? 'on' : 'off')
  changed()
}

export function useWaitingTipsEnabled(): boolean {
  return useSyncExternalStore(subscribe, readWaitingTipsEnabled, () => true)
}

export function parseDismissedTips(saved: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(saved ?? '[]')

    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** Keeps a closed tip closed on this device; false when the device would not save it. */
export function dismissTip(id: string): boolean {
  const ids = new Set(parseDismissedTips(readLocalStorage(DISMISSED_TIPS_KEY)))

  try {
    // Written here rather than with writeLocalStorage, which keeps a failure to itself.
    localStorage.setItem(DISMISSED_TIPS_KEY, JSON.stringify([...ids.add(id)]))
  } catch {
    return false
  }
  changed()

  return true
}

/** The closed tips as saved, a string so the snapshot stays equal between reads. */
export function useDismissedTips(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => readLocalStorage(DISMISSED_TIPS_KEY),
    () => null,
  )
}
