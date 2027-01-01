import { useSyncExternalStore } from 'react'

import { accountLeft, accountScoped, showsUser } from '../../../app/accountStorage'
import { readLocalStorage, writeLocalStorage } from '../../../app/localStorage'

const changed = 'mexerica:berga-screen-changed'

function subscribe(listener: () => void) {
  window.addEventListener(changed, listener)
  window.addEventListener('storage', listener)

  return () => {
    window.removeEventListener(changed, listener)
    window.removeEventListener('storage', listener)
  }
}

function preferenceKey(teamId: string, userId: string) {
  if (!teamId || !userId || accountLeft() || !showsUser(userId)) return undefined

  return accountScoped('mexerica.bergaScreen.' + JSON.stringify([teamId, userId]))
}

/** Whether this person tries Berga's new screen in this team, on this computer. Off by default. */
export function bergaScreenOn(teamId: string, userId: string): boolean {
  const key = preferenceKey(teamId, userId)

  return Boolean(key) && readLocalStorage(key ?? '') === '1'
}

export function useBergaScreen(teamId: string, userId: string) {
  return useSyncExternalStore(
    subscribe,
    () => bergaScreenOn(teamId, userId),
    () => false,
  )
}

export function setBergaScreen(teamId: string, userId: string, enabled: boolean) {
  const key = preferenceKey(teamId, userId)

  if (!key) return
  writeLocalStorage(key, enabled ? '1' : '0')
  window.dispatchEvent(new window.Event(changed))
}
