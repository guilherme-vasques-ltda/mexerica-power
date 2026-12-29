import { useMemo, useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'

import { VERSIONS, versionsAfter } from './news'

/** The last version whose news each account on this computer has read. */
const KEY = 'mexerica.whats-new.seen-versions'
const BEFORE_NEWS = '0.0.0'
const LATEST = VERSIONS.at(-1) ?? BEFORE_NEWS
const listeners = new Set<() => void>()

function read(): Record<string, string> | null {
  try {
    return JSON.parse(readLocalStorage(KEY) ?? 'null') as Record<string, string> | null
  } catch {
    return null
  }
}

function write(seen: Record<string, string>) {
  writeLocalStorage(KEY, JSON.stringify(seen))
  for (const listener of listeners) listener()
}

/** Runs before anyone can sign in: the accounts already here the first time came from a version
 * without this record, so all the news is new to them. Any other account starts up to date. */
export function rememberAccounts(userIds: string[]) {
  if (!read()) write(Object.fromEntries(userIds.map((id) => [id, BEFORE_NEWS])))
}

export function startAccount(userId: string) {
  const seen = read()

  if (seen && !(userId in seen)) write({ ...seen, [userId]: LATEST })
}

export const markNewsSeen = (userId: string) => write({ ...read(), [userId]: LATEST })

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) listener()
  }

  listeners.add(listener)
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** The versions the account has not read about yet, oldest first. */
export function useUnreadNews(userId: string | undefined): string[] {
  const seen = useSyncExternalStore(subscribe, () => (userId && read()?.[userId]) || LATEST)

  return useMemo(() => versionsAfter(seen), [seen])
}
