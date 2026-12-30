import { useSyncExternalStore } from 'react'

import { accountScoped, subscribeStorageAccount } from '../../app/accountStorage.ts'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { getBroadcastMode, subscribeBroadcastMode } from './broadcastStore.ts'
import {
  MAX_BROADCAST_TERMS,
  MAX_BROADCAST_TERM_LENGTH,
  parseBroadcastTerms,
} from './broadcastTerms.ts'

const STORAGE_KEY = 'mexerica.broadcast-mode.terms.v1'
const NO_TERMS: readonly string[] = []
const NO_ACCOUNT = { key: null, terms: NO_TERMS }
const listeners = new Set<() => void>()

type TermsSnapshot = { key: string | null; terms: readonly string[] }
let cached: { raw: string | null; snapshot: TermsSnapshot } | undefined
// What the person typed and has not saved, kept while Settings is closed or the mode hides it.
let draft: { key: string; text: string } | null = null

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

  // The list is only erased while sharing by a sign-out: it still covers the screen until the reload.
  if (raw === null && cached?.snapshot.key === key && getBroadcastMode()) return cached.snapshot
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

export function setBroadcastTermsDraft(key: string, text: string) {
  draft = { key, text }
  notify()
}

export function useBroadcastTermsDraft(key: string): string | null {
  return useSyncExternalStore(subscribe, () => (draft?.key === key ? draft.text : null))
}

export function termsLimit(): string {
  return t('Use up to {count} terms with {length} characters each.', {
    count: MAX_BROADCAST_TERMS,
    length: MAX_BROADCAST_TERM_LENGTH,
  })
}

export function saveBroadcastTerms(key: string, text: string): 'saved' | 'invalid' | 'failed' {
  if (key !== broadcastTermsKey() || getBroadcastMode()) return 'failed'

  return store(key, text)
}

function store(key: string, text: string): 'saved' | 'invalid' | 'failed' {
  const terms = parseBroadcastTerms(text)

  if (!terms) return 'invalid'
  try {
    if (terms.length > 0) localStorage.setItem(key, terms.join('\n'))
    else localStorage.removeItem(key)
  } catch {
    return 'failed'
  }
  if (draft?.key === key) draft = null
  notify()

  return 'saved'
}

// Turning the mode on, from anywhere, saves the unsaved list first: the person is about to share.
subscribeBroadcastMode(() => {
  if (!getBroadcastMode() || !draft || draft.key !== broadcastTermsKey()) return
  const result = store(draft.key, draft.text)

  if (result === 'saved') return
  const how = t('Turn off broadcast mode to view or edit your list.')

  toast.error(
    t('Your new terms are not hidden yet'),
    result === 'invalid' ? `${how} ${termsLimit()}` : how,
  )
})

/** Signing out leaves no list on the computer. Returns how to put it back if the sign-out fails. */
export function clearBroadcastTerms(everyAccount: boolean): () => void {
  const kept: [string, string][] = []
  const unsaved = draft

  // Or turning the mode on before the reload would save the list again.
  draft = null
  try {
    const own = broadcastTermsKey()

    for (const key of Object.keys(localStorage)) {
      if (everyAccount ? !key.startsWith(`${STORAGE_KEY}@`) : key !== own) continue
      kept.push([key, localStorage.getItem(key) ?? ''])
      localStorage.removeItem(key)
    }
  } catch {
    // Blocked storage has nothing to clear.
  }

  return () => {
    for (const [key, value] of kept) writeLocalStorage(key, value)
    draft = unsaved
    notify()
  }
}

/** Erases the lists of accounts this computer no longer has signed in, as when a sign-in expired. */
export function keepBroadcastTermsOf(accounts: readonly string[]): void {
  const kept = new Set(accounts.map((account) => `${STORAGE_KEY}@${account}`))

  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`${STORAGE_KEY}@`) && !kept.has(key)) localStorage.removeItem(key)
    }
  } catch {
    // Blocked storage has nothing to clear.
  }
}
