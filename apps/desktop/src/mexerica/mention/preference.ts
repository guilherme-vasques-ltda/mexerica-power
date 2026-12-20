import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const MENTION_MODELS_KEY = 'mexerica.mentionModels.enabled'

const listeners = new Set<() => void>()

export function readMentionModelsEnabled(): boolean {
  return readLocalStorage(MENTION_MODELS_KEY) !== 'off'
}

export function setMentionModelsEnabled(enabled: boolean): void {
  writeLocalStorage(MENTION_MODELS_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MENTION_MODELS_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** The local switch: suggest models in @ is on unless this device turned it off. */
export function useMentionModelsEnabled(): boolean {
  return useSyncExternalStore(subscribe, readMentionModelsEnabled, () => true)
}
