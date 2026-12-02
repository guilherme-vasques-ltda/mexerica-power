// A saved sign-in is sent only to the backend saved with it, compared by
// scheme, host and effective port. One saved with no backend is sent to none,
// and a backend that is blank or not an http(s) URL is none: nothing lists it,
// switches to it, adopts it, ends its session or touches its keychain item, on
// any backend. Another installation may share the file, so such a sign-in
// stays in it as it is, and reading the file never changes it.
//
// The keychain item such a sign-in names is never read, reused nor removed. A
// new sign-in takes another item, and one that names its backend and that same
// item is not used either: whose token the item holds cannot be told.

import { normalizedApi, OtherBackendError, signedIn, waiting } from '../auth/accounts.ts'

import type { StoredAccount } from '../auth/accounts.ts'

/** A sign-in saved with the backend that issued its token. */
export type Named = StoredAccount & { api: string }

export type SignInFile = StoredAccount & { accounts?: StoredAccount[] }

/** Whether `api` can be the backend saved with a sign-in: an http(s) URL. */
export function validBackend(api: unknown): api is string {
  if (typeof api !== 'string') return false
  try {
    const url = new URL(api.trim())

    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
  } catch {
    return false
  }
}

const named = (account: StoredAccount): account is Named => validBackend(account.api)

/** Whether `account`'s token may be sent to `api`: only to the backend saved with it. */
export function issuedBy(account: StoredAccount, api: string): account is Named {
  return named(account) && normalizedApi(account.api) === normalizedApi(api)
}

/** Refuses to save a token that names no backend, or another than `api`, the one in use. */
export function savedAs(cfg: { api?: string }, api: string): void {
  if (!named(cfg)) throw new Error('A sign-in must name the backend that issued it')
  if (normalizedApi(cfg.api) !== api) throw new OtherBackendError()
}

/**
 * What a sign-in file holds for the backend `api`, without changing it:
 * `active` is the account in use, only if `api` issued it; `waiting` are the
 * others, each for the backend saved with it, the file's active one among them
 * when another backend issued it (`parks`).
 *
 * `setAside` are the sign-ins nothing uses, as the file has them: those saved
 * with no backend, and those that name a keychain item one of them names too.
 * `holds` tells those items, and `itemFor` the item a new sign-in takes.
 */
export function signIns(file: SignInFile | null, api: string) {
  const { accounts = [], ...top } = file ?? {}
  const all = [...accounts, ...(signedIn(top) ? [top] : [])]
  const unnamed = all.filter((account) => !named(account))
  const holds = (item: string | undefined) =>
    item !== undefined && unnamed.some((account) => account.keychainAccount === item)
  const usable = (account: StoredAccount): account is Named =>
    named(account) && !holds(account.keychainAccount)
  const listed = accounts.filter(usable)
  const mine = signedIn(top) && usable(top)
  const elsewhere = mine && !issuedBy(top, api)

  return {
    active: mine && issuedBy(top, api) ? top : null,
    waiting: elsewhere ? waiting(listed, top, '', api).filter(named) : listed,
    parks: elsewhere,
    setAside: all.filter((account) => !usable(account)),
    holds,
    /** The account's key, or the next name after it that no set-aside sign-in names. */
    itemFor: (key: string) => {
      let item = key
      let n = 1

      while (holds(item)) {
        n += 1
        item = `${key}#${n}`
      }

      return item
    },
  }
}

/**
 * The file once `active` and `others` are saved. A sign-in set aside stays as
 * it was, waiting in the list: it gets no backend, joins no other account and
 * keeps the keychain item it names.
 */
export function signInFile(
  active: StoredAccount | null,
  others: StoredAccount[],
  setAside: StoredAccount[],
): SignInFile {
  const accounts = [...others, ...setAside]

  return { ...active, ...(accounts.length > 0 ? { accounts } : {}) }
}
