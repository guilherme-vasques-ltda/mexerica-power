// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { accountLeft, accountScoped, showsUser } from '../../app/accountStorage'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'

const changed = 'mexerica:specialist-pilot-changed'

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

  return accountScoped('mexerica.specialistPilot.' + JSON.stringify([teamId, userId]))
}

export function enrolledSpecialistPilot(teamId: string, userId: string) {
  const key = preferenceKey(teamId, userId)

  return key && readLocalStorage(key) === '1' ? key : undefined
}

export function useSpecialistPilot(teamId: string, userId: string) {
  return useSyncExternalStore(
    subscribe,
    () => enrolledSpecialistPilot(teamId, userId),
    () => undefined,
  )
}

export function setSpecialistPilot(teamId: string, userId: string, enabled: boolean) {
  const key = preferenceKey(teamId, userId)

  if (!key) return
  writeLocalStorage(key, enabled ? '1' : '0')
  window.dispatchEvent(new window.Event(changed))
}
