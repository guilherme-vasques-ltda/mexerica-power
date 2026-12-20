import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const BOT_FIX_KEY = 'mexerica.worktree.botFix'

const listeners = new Set<() => void>()

export function readBotFixEnabled(): boolean {
  return readLocalStorage(BOT_FIX_KEY) !== 'off'
}

export function setBotFixEnabled(enabled: boolean): void {
  writeLocalStorage(BOT_FIX_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === BOT_FIX_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** The local "Ask the Bot to fix" switch: on unless this device turned it off. */
export function useBotFixEnabled(): boolean {
  return useSyncExternalStore(subscribe, readBotFixEnabled, () => true)
}
