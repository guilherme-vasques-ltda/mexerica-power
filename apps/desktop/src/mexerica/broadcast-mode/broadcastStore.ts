import { useSyncExternalStore } from 'react'

import { coverPrivateMedia } from './privateMediaStore.ts'

export const BROADCAST_MODE_STORAGE_KEY = 'mexerica.broadcast-mode.v1'

const listeners = new Set<() => void>()

function readStoredValue(): boolean {
  try {
    return (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(BROADCAST_MODE_STORAGE_KEY) === '1'
    )
  } catch {
    return false
  }
}

let enabled: boolean = readStoredValue()

coverPrivateMedia(enabled)

function notify() {
  for (const listener of listeners) listener()
}

export function subscribeBroadcastMode(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== BROADCAST_MODE_STORAGE_KEY) return
    const next = event.newValue === '1'

    if (next !== enabled) {
      enabled = next
      coverPrivateMedia(next)
      notify()
    }
  })
}

export function getBroadcastMode(): boolean {
  return enabled
}

export function setBroadcastMode(next: boolean): void {
  if (enabled === next) return
  enabled = next
  coverPrivateMedia(next)
  try {
    if (typeof localStorage !== 'undefined') {
      if (next) localStorage.setItem(BROADCAST_MODE_STORAGE_KEY, '1')
      else localStorage.removeItem(BROADCAST_MODE_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors (private mode, quota, restricted contexts).
  }
  notify()
}

export function toggleBroadcastMode(): void {
  setBroadcastMode(!enabled)
}

export function useBroadcastModeEnabled(): boolean {
  return useSyncExternalStore(subscribeBroadcastMode, getBroadcastMode, () => false)
}
