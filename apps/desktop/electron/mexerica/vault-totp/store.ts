// Where a login's one-time code key is kept (MEP-804): one item of the OS credential store per
// account, device and login, never in the login's sealed body. The body stays v2 for every
// client, other devices that open the login never get the key, and nothing reaches the server.
// The cost is setting it up again on each Desktop, without a Vault backup.
//
// A record opens only for the account, device, login and revision it was saved for. A newer
// revision of the login (an edit here or elsewhere, a rotation) suspends it until the person
// confirms it again. With no secure credential store (a dev build, a Linux without a Secret
// Service) nothing is kept: there is no file fallback.
import { parseTotpUri, TotpError } from '../../vault/totp.ts'

import { MAX_ALLOWED_DOMAINS, checkAllowedDomains } from './domains.ts'

import type { TokenStore } from '../../auth/token-store.ts'
import type { TotpAlgorithm, TotpKey } from '../../vault/totp.ts'

export type TotpState =
  | { state: 'unavailable' }
  | { state: 'absent' }
  | { state: 'needs_confirmation'; origins: string[] }
  | { state: 'configured'; origins: string[]; revision: number }

export type TotpSaveError =
  'unavailable' | 'invalid_uri' | 'invalid_origin' | 'not_a_login' | 'revision_changed' | 'absent'
export type TotpResult = { ok: true } | { ok: false; code: TotpSaveError }

export type TotpStoreDeps = {
  /** Whether the OS credential store may be used: the packaged app only. */
  secure: () => boolean
  keychain: TokenStore
  /** The signed-in account and this device's id in the Vault. */
  who: () => Promise<{ userId: string; api: string; deviceId: string }>
  /** The login as the server has it now, opened on this device; throws when it cannot. */
  login: (id: string) => Promise<{ revision: number; type: string }>
  /** The ids of the entries this device lists now, or null when the list could not be read. */
  listIds: () => Promise<string[] | null>
}

type Who = Awaited<ReturnType<TotpStoreDeps['who']>>
type Record_ = Who & {
  v: 1
  id: string
  revision: number
  algorithm: TotpAlgorithm
  digits: 6 | 8
  period: number
  key: string
  origins: string[]
}
type Index = { v: 1; ids: string[]; removed: string[] }

const RECORD_VERSION = 1
const ALGORITHMS = new Set<unknown>(['SHA1', 'SHA256', 'SHA512'])

const accountOf = (who: Who, name: string) => `${who.userId}@${who.api}#${who.deviceId}#${name}`

/** Whether a parsed record holds a usable key and parameters. */
const wellFormed = (r: Partial<Record_>) =>
  ALGORITHMS.has(r.algorithm) &&
  (r.digits === 6 || r.digits === 8) &&
  typeof r.period === 'number' &&
  typeof r.key === 'string' &&
  Array.isArray(r.origins) &&
  r.origins.length <= MAX_ALLOWED_DOMAINS

function recordOf(raw: string | null, who: Who, id: string): Record_ | null {
  if (!raw) return null
  try {
    const r = JSON.parse(raw) as Partial<Record_>

    // The binding inside the record must match where it was read from.
    if (r.v !== RECORD_VERSION || r.userId !== who.userId || r.api !== who.api) return null
    if (r.deviceId !== who.deviceId || r.id !== id || !Number.isSafeInteger(r.revision)) return null

    return wellFormed(r) ? (r as Record_) : null
  } catch {
    return null
  }
}

/** The list of this account's and device's codes, with the deletes still pending. */
async function readIndexOf(keychain: TokenStore, who: Who): Promise<Index> {
  const raw = await keychain.get(accountOf(who, 'index')).catch(() => null)
  const parsed = raw ? (JSON.parse(raw) as Partial<Index>) : null

  return {
    v: 1,
    ids: Array.isArray(parsed?.ids) ? parsed.ids : [],
    removed: Array.isArray(parsed?.removed) ? parsed.removed : [],
  }
}

const writeIndexOf = (keychain: TokenStore, who: Who, index: Index) =>
  keychain.set(accountOf(who, 'index'), JSON.stringify(index))

export function createTotpStore(d: TotpStoreDeps) {
  const queues = new Map<string, Promise<unknown>>()
  /** Removed here: unusable at once, even while the credential store still holds the item. */
  const removed = new Set<string>()

  /** Runs `work` after every earlier change of the same item. */
  const serial = <T>(id: string, work: () => Promise<T>): Promise<T> => {
    const run = (queues.get(id) ?? Promise.resolve()).catch(() => null).then(work)

    queues.set(id, run)

    return run
  }
  const readIndex = (who: Who) => readIndexOf(d.keychain, who)
  const writeIndex = (who: Who, index: Index) => writeIndexOf(d.keychain, who, index)
  const read = async (who: Who, id: string) => {
    // A delete the credential store refused is still pending: the item is gone for every use.
    if (removed.has(accountOf(who, id)) || (await readIndex(who)).removed.includes(id)) return null
    const raw = await d.keychain.get(accountOf(who, id))

    return recordOf(raw, who, id)
  }
  /** The login now, or a refusal: not readable, not a login, or another revision. */
  const loginAt = async (id: string, revision?: number): Promise<TotpSaveError | null> => {
    const login = await d.login(id).catch(() => null)

    if (!login) return 'unavailable'
    if (login.type !== 'login') return 'not_a_login'

    return revision === undefined || login.revision === revision ? null : 'revision_changed'
  }
  const forget = async (who: Who, id: string) => {
    const account = accountOf(who, id)

    removed.add(account)
    const index = await readIndex(who)

    index.ids = index.ids.filter((known) => known !== id)
    const deleted = await d.keychain.delete(account).then(
      () => true,
      () => false,
    )

    if (deleted) removed.delete(account)
    index.removed = deleted
      ? index.removed.filter((known) => known !== id)
      : [...new Set([...index.removed, id])]
    await writeIndex(who, index).catch(() => null)
  }

  return {
    async state(id: string): Promise<TotpState> {
      if (!d.secure()) return { state: 'unavailable' }
      const who = await d.who()
      const record = await read(who, id).catch(() => null)

      if (!record) return { state: 'absent' }
      const login = await d.login(id).catch(() => null)

      if (!login) return { state: 'unavailable' }
      const { origins, revision } = record

      return login.type === 'login' && login.revision === revision
        ? { state: 'configured', origins, revision }
        : { state: 'needs_confirmation', origins }
    },

    /** Reads the link once, keeps only the key and parameters, and replaces any earlier code. */
    save(id: string, revision: number, uri: string, domains: unknown): Promise<TotpResult> {
      return serial(id, async (): Promise<TotpResult> => {
        if (!d.secure()) return { ok: false, code: 'unavailable' }
        let secret: TotpKey

        try {
          secret = parseTotpUri(uri)
        } catch (error) {
          if (error instanceof TotpError) return { ok: false, code: 'invalid_uri' }
          throw error
        }
        try {
          const domainsOk = checkAllowedDomains(domains)

          if (!domainsOk.ok) return { ok: false, code: 'invalid_origin' }
          const refused = await loginAt(id, revision)

          if (refused) return { ok: false, code: refused }
          const who = await d.who()
          const record: Record_ = {
            v: RECORD_VERSION,
            ...who,
            id,
            revision,
            algorithm: secret.algorithm,
            digits: secret.digits,
            period: secret.period,
            key: secret.key.toString('base64'),
            origins: domainsOk.origins,
          }
          const account = accountOf(who, id)

          // One write replaces the item: on a failure the earlier code stays as it was.
          await d.keychain.set(account, JSON.stringify(record))
          removed.delete(account)
          const index = await readIndex(who)

          index.ids = [...new Set([...index.ids, id])]
          index.removed = index.removed.filter((known) => known !== id)
          await writeIndex(who, index)

          return { ok: true }
        } catch {
          return { ok: false, code: 'unavailable' }
        } finally {
          secret.key.fill(0)
        }
      })
    },

    /** The person confirms the code still belongs to the login at `revision`. */
    confirm(id: string, revision: number): Promise<TotpResult> {
      return serial(id, async (): Promise<TotpResult> => {
        if (!d.secure()) return { ok: false, code: 'unavailable' }
        const who = await d.who()
        const record = await read(who, id).catch(() => null)

        if (!record) return { ok: false, code: 'absent' }
        const refused = await loginAt(id, revision)

        if (refused) return { ok: false, code: refused }
        try {
          await d.keychain.set(accountOf(who, id), JSON.stringify({ ...record, revision }))

          return { ok: true }
        } catch {
          return { ok: false, code: 'unavailable' }
        }
      })
    },

    remove(id: string): Promise<TotpResult> {
      return serial(id, async (): Promise<TotpResult> => {
        if (!d.secure()) return { ok: false, code: 'unavailable' }
        await forget(await d.who(), id)

        return { ok: true }
      })
    },

    /**
     * The key for a fill, only for this account, device and the login's current revision. The
     * caller zeroes `secret.key` once the code is computed.
     */
    async forUse(id: string) {
      if (!d.secure()) return null
      const who = await d.who()
      const record = await read(who, id).catch(() => null)

      if (!record || (await loginAt(id, record.revision))) return null

      return {
        revision: record.revision,
        origins: record.origins,
        secret: {
          algorithm: record.algorithm,
          digits: record.digits,
          period: record.period,
          key: Buffer.from(record.key, 'base64'),
        } satisfies TotpKey,
      }
    },

    /** The logins with a code on this account and device. */
    async configured(): Promise<string[]> {
      if (!d.secure()) return []

      return (await readIndex(await d.who())).ids
    },

    /** Deletes the codes of logins gone from the Vault and retries failed deletes. Offline, keeps all. */
    async reconcile(): Promise<void> {
      if (!d.secure()) return
      const who = await d.who()
      const listed = await d.listIds().catch(() => null)
      const index = await readIndex(who)
      const gone = listed ? index.ids.filter((id) => !listed.includes(id)) : []

      for (const id of new Set([...gone, ...index.removed])) await serial(id, () => forget(who, id))
    },
  }
}

export type TotpStore = ReturnType<typeof createTotpStore>
