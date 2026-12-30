import { useSyncExternalStore } from 'react'

import { accountScoped, subscribeStorageAccount } from '../../app/accountStorage.ts'
import { readLocalStorage } from '../../app/localStorage.ts'

import { getBroadcastMode } from './broadcastStore.ts'
import { parseBroadcastTerms } from './broadcastTerms.ts'

const STORAGE_KEY = 'mexerica.broadcast-mode.terms.v1'
const NO_TERMS: readonly string[] = []
const NO_ACCOUNT = { key: null, terms: NO_TERMS }
const listeners = new Set<() => void>()

type TermsSnapshot = { key: string | null; terms: readonly string[] }
let cached: { raw: string | null; snapshot: TermsSnapshot } | undefined

export function broadcastTermsKey(): string | null {
  const key = accountScoped(STORAGE_KEY)

  return key === STORAGE_KEY ? null : key
}

function getBroadcastTerms(): TermsSnapshot {
  const key = broadcastTermsKey()

  if (!key) {
    cached = undefined

    return NO_ACCOUNT
  }
  const raw = readLocalStorage(key)

  if (cached?.snapshot.key !== key || cached.raw !== raw) {
    cached = { raw, snapshot: { key, terms: (raw && parseBroadcastTerms(raw)) || NO_TERMS } }
  }

  return cached.snapshot
}

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const stopFollowingAccount = subscribeStorageAccount(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === broadcastTermsKey()) listener()
  }

  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    stopFollowingAccount()
    window.removeEventListener('storage', onStorage)
  }
}

export function useBroadcastTerms(): TermsSnapshot {
  return useSyncExternalStore(subscribe, getBroadcastTerms, () => NO_ACCOUNT)
}

export function saveBroadcastTerms(key: string, draft: string): 'saved' | 'invalid' | 'failed' {
  if (key !== broadcastTermsKey() || getBroadcastMode()) return 'failed'
  const terms = parseBroadcastTerms(draft)

  if (!terms) return 'invalid'
  try {
    if (terms.length > 0) localStorage.setItem(key, terms.join('\n'))
    else localStorage.removeItem(key)
  } catch {
    return 'failed'
  }
  notify()

  return 'saved'
}
