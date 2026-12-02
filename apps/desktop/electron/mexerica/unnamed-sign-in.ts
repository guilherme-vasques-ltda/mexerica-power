// A saved sign-in is sent only to the backend saved with it, compared by
// scheme, host and effective port. One saved with no backend is sent to none:
// nothing lists it, switches to it, adopts it, ends its session or touches its
// keychain item, on any backend. Another installation may share the file, so
// such a sign-in stays in it as it is, and reading the file never changes it.

import { normalizedApi, OtherBackendError, signedIn, waiting } from '../auth/accounts.ts'

import type { StoredAccount } from '../auth/accounts.ts'

/** A sign-in saved with the backend that issued its token. */
export type Named = StoredAccount & { api: string }

type SignInFile = StoredAccount & { accounts?: StoredAccount[] }

const named = (account: StoredAccount): account is Named => Boolean(account.api?.trim())

/** Whether `account`'s token may be sent to `api`: only to the backend saved with it. */
export function issuedBy(account: StoredAccount, api: string): account is Named {
  return named(account) && normalizedApi(account.api) === normalizedApi(api)
}

/** Refuses to save a token that names no backend, or another than `api`, the one in use. */
export function savedAs(cfg: { api?: string }, api: string): void {
  if (!cfg.api) throw new Error('A sign-in must name the backend that issued it')
  if (normalizedApi(cfg.api) !== api) throw new OtherBackendError()
}

/**
 * What a sign-in file holds for the backend `api`, without changing it:
 * `active` is the account in use, only if `api` issued it; `waiting` are the
 * others, each for the backend saved with it, the file's active one among them
 * when another backend issued it (`parks`); `unnamed` are those saved with no
 * backend, as the file has them, and `holds` tells their keychain items.
 */
export function signIns(file: SignInFile | null, api: string) {
  const { accounts = [], ...top } = file ?? {}
  const listed = accounts.filter(named)
  const elsewhere = signedIn(top) && named(top) && !issuedBy(top, api)
  const unnamed = [
    ...accounts.filter((account) => !named(account)),
    ...(signedIn(top) && !named(top) ? [top] : []),
  ]

  return {
    active: signedIn(top) && issuedBy(top, api) ? top : null,
    waiting: elsewhere ? waiting(listed, top, '', api).filter(named) : listed,
    parks: elsewhere,
    unnamed,
    holds: (item: string | undefined) =>
      item !== undefined && unnamed.some((account) => account.keychainAccount === item),
  }
}

/**
 * The file once `active` and `others` are saved. A sign-in saved with no
 * backend stays as it was, waiting in the list: it gets no backend, joins no
 * other account and keeps the keychain item it names.
 */
export function signInFile(
  active: StoredAccount | null,
  others: StoredAccount[],
  unnamed: StoredAccount[],
): SignInFile {
  const accounts = [...others, ...unnamed]

  return { ...active, ...(accounts.length > 0 ? { accounts } : {}) }
}
