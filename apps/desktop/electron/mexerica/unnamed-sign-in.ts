// Every sign-in this build saves names the backend that issued its token. A
// saved one that names none predates this build, so the built-in backend never
// issued it, and its token is not sent there.

import { signedIn } from '../auth/accounts.ts'
import { readYaml, writeYaml } from '../auth/yaml-file.ts'

import type { StoredAccount } from '../auth/accounts.ts'

const BUILT_IN_HOST = 'api.mexerica.app'

/** Whether `api` is the backend this build starts on. */
export function isBuiltIn(api: string): boolean {
  try {
    return new URL(api.trim()).hostname.replace(/\.$/u, '') === BUILT_IN_HOST
  } catch {
    return false
  }
}

/**
 * Whether `account` may be used on `api`. The built-in backend takes only a
 * sign-in that names its backend; elsewhere one that names none is the current
 * backend's, as before.
 */
export function usableOn(account: StoredAccount, api: string): boolean {
  return Boolean(account.api) || !isBuiltIn(api)
}

/** The accounts of `accounts` that may be used on `api`. */
export function usableAccounts(accounts: StoredAccount[], api: string): StoredAccount[] {
  return accounts.filter((account) => usableOn(account, api))
}

type SignInFile = StoredAccount & { accounts?: StoredAccount[] }

/**
 * The sign-in file at `path`, read for use on `api`. On the built-in backend
 * an active sign-in that names no backend is signed out before anything reads
 * it, so its token is never sent or given a backend it did not come from. The
 * accounts waiting in the list stay as they are; one that names no backend is
 * refused when it is asked for (`usableOn`). Its keychain item is another
 * build's and is left alone.
 */
export async function readSignInFile<T extends SignInFile>(
  path: string,
  api: string,
): Promise<T | null> {
  const file = await readYaml<T>(path)

  if (!file || file.api || !signedIn(file) || !isBuiltIn(api)) return file
  const kept = (file.accounts?.length ? { accounts: file.accounts } : {}) as T

  await writeYaml(path, kept)

  return kept
}
