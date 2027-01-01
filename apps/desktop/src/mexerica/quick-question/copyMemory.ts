import { useSyncExternalStore } from 'react'

import { accountScoped, subscribeStorageAccount } from '../../app/accountStorage.ts'

/** What this app knows about the personal copy of one exact content. */
export type Copy = {
  key: string
  savedId?: string
  saving?: boolean
  uncertain?: boolean
  conflict?: boolean
}

const LIMIT = 20
/** Memory only: the same title and text keep the same key, however the preview got back to them. */
const copies = new Map<string, Copy>()
const listeners = new Set<() => void>()

function changed(): void {
  for (const listener of listeners) listener()
}

export function forgetCopies(): void {
  copies.clear()
  changed()
}

subscribeStorageAccount(forgetCopies)

export const copyId = (teamId: string, userId: string, title: string, content: string) =>
  accountScoped(JSON.stringify([teamId, userId, title, content]))

export const readCopy = (id: string) => copies.get(id)

export function writeCopy(id: string, copy: Copy): void {
  copies.delete(id)
  copies.set(id, copy)
  const oldest = copies.keys().next().value

  if (copies.size > LIMIT && oldest !== undefined) copies.delete(oldest)
  changed()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const useCopy = (id: string) => useSyncExternalStore(subscribe, () => readCopy(id))
