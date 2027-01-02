import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { useCurrentUser } from '../../hooks/useCurrentUser'

const listeners = new Set<() => void>()
const prefix = 'mexerica.nextPrompt.hidden.'

export function showsNextPrompt(accountId: string | undefined): boolean {
  return !accountId || readLocalStorage(`${prefix}${accountId}`) !== '1'
}

export function setShowsNextPrompt(accountId: string, show: boolean) {
  if (!accountId) return
  writeLocalStorage(`${prefix}${accountId}`, show ? '0' : '1')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(prefix)) listener()
  }

  listeners.add(listener)
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useShowsNextPrompt(): boolean {
  const accountId = useCurrentUser()?.id

  return useSyncExternalStore(
    subscribe,
    () => showsNextPrompt(accountId),
    () => true,
  )
}
