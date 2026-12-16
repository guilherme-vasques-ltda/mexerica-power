// The items one-time codes use in the OS credential store (MEP-804): their names, the index of
// an account and device, and the item that holds one login's key, bound to where it belongs.
// store.ts decides when each is written.
import { MAX_ALLOWED_DOMAINS } from './domains.ts'

import type { TokenStore } from '../../auth/token-store.ts'
import type { TotpAlgorithm, TotpKey } from '../../vault/totp.ts'

export type Who = { userId: string; api: string; deviceId: string }
/** One sign-in of `Who`: its signal aborts at a sign-out or another account, same one included. */
export type Session = Who & { signal: AbortSignal }
/** What a save is for: the session, login and revision its window was opened for. */
export type TotpTarget = Session & { id: string; revision: number }

export type Stored = Who & {
  id: string
  revision: number
  v: 1
  slot: string
  algorithm: TotpAlgorithm
  digits: 6 | 8
  period: number
  key: string
  origins: string[]
}
/** `items` names each login's item as `id#slot`; `trash`, the items still to delete. */
export type Index = { v: 1; items: string[]; trash: string[] }

export const VERSION = 1
const ALGORITHMS = new Set<unknown>(['SHA1', 'SHA256', 'SHA512'])
const ITEM = /^[\da-z-]{1,64}#[\w-]{12}$/u
const LOGIN_ID = /^[\da-z-]{1,64}$/u

/** A Vault entry id as this device names it: a lowercase UUID. */
export const isLoginId = (id: unknown): id is string => typeof id === 'string' && LOGIN_ID.test(id)

export const accountOf = (who: Who, name: string) =>
  `${who.userId}@${who.api}#${who.deviceId}#${name}`
export const sameWho = (a: Partial<Who>, b: Who) =>
  a.userId === b.userId && a.api === b.api && a.deviceId === b.deviceId
export const idOf = (item: string) => item.slice(0, item.indexOf('#'))
export const itemOf = (index: Index, id: string) => index.items.find((item) => idOf(item) === id)

export function storedOf(raw: string | null, who: Who, item: string): Stored | null {
  if (!raw) return null
  try {
    const r = JSON.parse(raw) as Partial<Stored>

    // The binding inside the item must match where it was read from.
    if (r.v !== VERSION || !sameWho(r, who) || [r.id, r.slot].join('#') !== item) return null
    const usable =
      Number.isSafeInteger(r.revision) &&
      ALGORITHMS.has(r.algorithm) &&
      (r.digits === 6 || r.digits === 8) &&
      typeof r.period === 'number' &&
      typeof r.key === 'string' &&
      Array.isArray(r.origins) &&
      r.origins.length <= MAX_ALLOWED_DOMAINS

    return usable ? (r as Stored) : null
  } catch {
    return null
  }
}

const itemsIn = (value: unknown) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string' && ITEM.test(item))

/** The index of `who`; throws when it cannot be read or is not one, so nothing overwrites it. */
export async function readIndexOf(keychain: TokenStore, who: Who): Promise<Index> {
  const raw = await keychain.get(accountOf(who, 'index'))

  if (!raw) return { v: VERSION, items: [], trash: [] }
  const parsed = JSON.parse(raw) as Partial<Index>

  if (parsed.v !== VERSION || !itemsIn(parsed.items) || !itemsIn(parsed.trash))
    throw new Error('The one-time code index is not readable.')

  return parsed as Index
}

export const storedFor = (target: TotpTarget, slot: string, secret: TotpKey, origins: string[]) =>
  ({
    v: VERSION,
    userId: target.userId,
    api: target.api,
    deviceId: target.deviceId,
    id: target.id,
    revision: target.revision,
    slot,
    algorithm: secret.algorithm,
    digits: secret.digits,
    period: secret.period,
    key: secret.key.toString('base64'),
    origins,
  }) satisfies Stored

export const writeIndexOf = (keychain: TokenStore, who: Who, index: Index) =>
  keychain.set(accountOf(who, 'index'), JSON.stringify(index))

/**
 * Deletes the trash; an item the store refuses to delete stays listed for the next time.
 * `stillOn` throws once the session it runs for ended: checked after each await, before each write.
 */
export async function tidyIn(keychain: TokenStore, who: Who, stillOn: () => void = () => {}) {
  const index = await readIndexOf(keychain, who)
  const left: string[] = []

  for (const item of index.trash) {
    const account = accountOf(who, item)

    stillOn()
    const gone = await keychain.delete(account).then(
      () => true,
      async () => (await keychain.get(account).catch(() => '')) === null,
    )

    if (!gone) left.push(item)
  }
  stillOn()
  if (left.length !== index.trash.length)
    await writeIndexOf(keychain, who, { ...index, trash: left })
}
