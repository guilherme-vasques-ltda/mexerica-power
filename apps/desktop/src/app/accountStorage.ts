// State that belongs to an account (its last team, its open tabs) is stored
// under that account's key, so switching accounts never restores another
// account's teams. Set once per page load: switching reloads every window.

import { readLocalStorage, writeLocalStorage } from './localStorage.ts'

// The account that inherits the state stored before it was kept per account.
const LEGACY_OWNER_KEY = 'nuphos.accountStorage.legacyOwner'

let account: string | null = null
const accountListeners = new Set<() => void>()

export function subscribeStorageAccount(listener: () => void): () => void {
  accountListeners.add(listener)

  return () => {
    accountListeners.delete(listener)
  }
}

/** The account this window shows, `<user id>@<backend>`. */
export function setStorageAccount(key: string | null): void {
  const changed = account !== key

  account = key
  if (key && !readLocalStorage(LEGACY_OWNER_KEY)) writeLocalStorage(LEGACY_OWNER_KEY, key)
  if (changed) for (const listener of accountListeners) listener()
}

let left = false

/** Another account is taking this window: what its page backed up no longer holds it open. */
export function leaveStorageAccount(): void {
  left = true
}

export const accountLeft = (): boolean => left

/** Whether `userId` is who this window shows; also before it shows anyone. */
export function showsUser(userId: string): boolean {
  return !account || account.startsWith(`${userId}@`)
}

/** Who this window shows, by id; null before there is anyone. */
export const storageUser = (): string | null => account?.slice(0, account.lastIndexOf('@')) ?? null

/** `key` for the account this window shows; `key` itself before there is one. */
export function accountScoped(key: string): string {
  return account ? `${key}@${account}` : key
}

/** Reads an account's value, falling back once to what was stored before accounts were kept apart. */
export function readAccountStorage(key: string): string | null {
  const scoped = readLocalStorage(accountScoped(key))

  if (scoped !== null || !account || readLocalStorage(LEGACY_OWNER_KEY) !== account) return scoped

  return readLocalStorage(key)
}

export function writeAccountStorage(key: string, value: string): void {
  writeLocalStorage(accountScoped(key), value)
}
