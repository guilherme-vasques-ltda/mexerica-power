// Links waiting for a conversation's editor, held in the signed-in window.
import { useSyncExternalStore } from 'react'

import { accountLeft, accountScoped } from '../../app/accountStorage.ts'

const pending = new Map<string, readonly string[]>()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())
const expiry = 15_000
let owner: string | undefined
let account: string | undefined

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function queueDraftLinks(userId: string, key: string, links: readonly string[]) {
  if (userId !== owner || account !== accountScoped('') || accountLeft()) return false
  const batch = [...new Set([...(pending.get(key) ?? []), ...links])]

  pending.set(key, batch)
  notify()
  if (typeof window !== 'undefined')
    window.setTimeout(() => {
      if (pending.get(key) === batch) takeDraftLinks(key)
    }, expiry)

  return true
}

export function takeDraftLinks(key: string): readonly string[] {
  const links = pending.get(key)

  if (!links) return []
  pending.delete(key)
  notify()

  return account === accountScoped('') && !accountLeft() ? links : []
}

export function scopePendingDraftLinks(userId?: string) {
  const nextAccount = accountScoped('')

  if (owner === userId && account === nextAccount) return
  owner = userId
  account = nextAccount
  if (pending.size === 0) return
  pending.clear()
  notify()
}

export function usePendingDraftLinks(key: string | undefined) {
  return useSyncExternalStore(subscribe, () => (key ? pending.get(key) : undefined))
}
