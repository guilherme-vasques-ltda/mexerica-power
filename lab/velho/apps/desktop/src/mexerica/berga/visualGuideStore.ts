// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'

const KEY_PREFIX = 'mexerica.bergaVisualGuide.v1:'
const listeners = new Set<() => void>()
let version = 0
let reopenEpoch = 0

function storageKey(teamId: string, userId: string): string {
  return `${KEY_PREFIX}${userId}:${teamId}`
}

function notify() {
  version += 1
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key?.startsWith(KEY_PREFIX)) notify()
  })
}

export function isVisualGuideCompleted(teamId: string, userId: string): boolean {
  if (!teamId || !userId) return true

  return readLocalStorage(storageKey(teamId, userId)) === 'done'
}

export function completeVisualGuide(teamId: string, userId: string) {
  if (!teamId || !userId) return
  writeLocalStorage(storageKey(teamId, userId), 'done')
  notify()
}

export function reopenVisualGuide(teamId: string, userId: string) {
  if (!teamId || !userId) return
  try {
    localStorage.removeItem(storageKey(teamId, userId))
  } catch {
    writeLocalStorage(storageKey(teamId, userId), '')
  }
  reopenEpoch += 1
  notify()
}

export function useVisualGuideState(teamId: string | undefined, userId: string | undefined) {
  useSyncExternalStore(subscribe, () => version)
  if (!teamId || !userId) return { open: false, epoch: reopenEpoch }

  return { open: !isVisualGuideCompleted(teamId, userId), epoch: reopenEpoch }
}
