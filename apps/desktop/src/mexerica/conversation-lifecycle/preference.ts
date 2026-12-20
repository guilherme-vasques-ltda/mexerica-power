import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const CONVERSATION_LIFECYCLE_KEY = 'mexerica.conversationLifecycle.enabled'

const listeners = new Set<() => void>()

export function readConversationLifecycleEnabled(): boolean {
  return readLocalStorage(CONVERSATION_LIFECYCLE_KEY) !== 'off'
}

export function setConversationLifecycleEnabled(enabled: boolean): void {
  writeLocalStorage(CONVERSATION_LIFECYCLE_KEY, enabled ? 'on' : 'off')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CONVERSATION_LIFECYCLE_KEY) listener()
  }

  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** The local switch for Done for now, Snooze and the lifecycle filters: on unless turned off. */
export function useConversationLifecycleEnabled(): boolean {
  return useSyncExternalStore(subscribe, readConversationLifecycleEnabled, () => true)
}
