// Where a login's one-time code key is kept (MEP-804): items of the OS credential store per
// account, device and login, never in the login's sealed body. The body stays v2 for every
// client, other devices that open the login never get the key, and nothing reaches the server.
// The cost is setting it up again on each Desktop, without a Vault backup.
//
// One index item per account and device names the item that holds each login's code; an item
// the index does not name is never read, and the ones it lists as trash get deleted. Changes run
// one at a time and the index write is their commit: a save lists its new item as trash before
// writing it, a removal drops the login from the index before deleting anything. A failure so
// leaves the earlier code or none, never half of one. The key opens only for the account,
// device, login and revision it was saved for; a newer revision suspends it until the person
// confirms it again. Where codes cannot be kept safely (platform.ts) nothing is kept.
import { randomBytes } from 'node:crypto'

import { parseTotpUri, TotpError } from '../../vault/totp.ts'

import { checkAllowedDomains } from './domains.ts'
import {
  VERSION,
  accountOf,
  idOf,
  isLoginId,
  itemOf,
  readIndexOf,
  sameWho,
  storedFor,
  storedOf,
  tidyIn,
  writeIndexOf,
} from './store-items.ts'

import type { TokenStore } from '../../auth/token-store.ts'
import type { TotpKey } from '../../vault/totp.ts'
import type { Index, Session, TotpTarget } from './store-items.ts'

export type { Session, TotpTarget, Who } from './store-items.ts'
export { isLoginId } from './store-items.ts'

export type TotpState =
  | { state: 'unavailable' }
  | { state: 'absent' }
  | { state: 'needs_confirmation'; origins: string[] }
  | { state: 'configured'; origins: string[]; revision: number }

export type TotpSaveError =
  | 'unavailable'
  | 'invalid_uri'
  | 'invalid_origin'
  | 'not_a_login'
  | 'revision_changed'
  | 'absent'
  | 'cancelled'
export type TotpResult = { ok: true } | { ok: false; code: TotpSaveError }

const fail = (code: TotpSaveError): TotpResult => ({ ok: false, code })
const done: TotpResult = { ok: true }

export type TotpStoreDeps<S extends Session = Session> = {
  /** Whether codes may be kept here: the packaged app on a supported system (platform.ts). */
  secure: () => boolean
  keychain: TokenStore
  /** The session now: the signed-in account and this device's Vault id; throws without one. */
  who: () => Promise<S>
  /** The login as the server has it now, opened on this device; throws when it cannot. */
  login: (id: string) => Promise<{ revision: number; type: string }>
  /** The ids of the entries `session` lists, read as that session only; throws once it ended. */
  listIds: (session: S) => Promise<string[] | null>
}

/** Runs each piece of work alone, after every earlier one. */
function oneAtATime() {
  let tail: Promise<unknown> = Promise.resolve()

  return <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.catch(() => null).then(work)

    tail = run

    return run
  }
}

export function createTotpStore<S extends Session = Session>(d: TotpStoreDeps<S>) {
  const locked = oneAtATime()
  const ended = (session: Session) => session.signal.aborted
  /** Throws once `session` ended: checked after each read and before each write or delete. */
  const stillOn = (session: Session) => {
    if (ended(session)) throw new Error('Signed out.')
  }
  const readIndex = async (session: Session) => {
    const index = await readIndexOf(d.keychain, session)

    stillOn(session)

    return index
  }
  const writeIndex = (session: Session, index: Index) => {
    stillOn(session)

    return writeIndexOf(d.keychain, session, index)
  }
  const read = async (session: Session, id: string) => {
    const item = itemOf(await readIndex(session), id)

    return item ? storedOf(await d.keychain.get(accountOf(session, item)), session, item) : null
  }
  const tidy = (session: Session) => tidyIn(d.keychain, session, () => stillOn(session))
  const tidyQuietly = (session: Session) => tidy(session).catch(() => null)
  /** The login now, or a refusal: not readable, not a login, or another revision. */
  const loginAt = async (id: string, revision: number): Promise<TotpSaveError | null> => {
    const login = await d.login(id).catch(() => null)

    if (!login) return 'unavailable'
    if (login.type !== 'login') return 'not_a_login'

    return login.revision === revision ? null : 'revision_changed'
  }
  /** Whether work for `session` may go on: not signed out since, and its window still open. */
  const current = async (session: Session, open: () => boolean = () => true) =>
    !ended(session) && sameWho(await d.who(), session) && !ended(session) && open()
  /** Drops `id` from the index first: from then on its key is never read, deleted or not. */
  const forget = async (session: Session, id: string) => {
    const index = await readIndex(session)
    const item = itemOf(index, id)

    if (!item) return
    await writeIndex(session, {
      v: VERSION,
      items: index.items.filter((known) => known !== item),
      trash: [...index.trash, item],
    })
    await tidyQuietly(session)
  }
  const commit = async (
    target: TotpTarget,
    secret: TotpKey,
    origins: string[],
    open: () => boolean,
  ) => {
    const index = await readIndex(target)
    const slot = randomBytes(9).toString('base64url')
    const item = `${target.id}#${slot}`
    const earlier = itemOf(index, target.id)

    // Listed as trash before it exists: a failure from here on leaves nothing new in use.
    await writeIndex(target, { ...index, trash: [...index.trash, item] })
    stillOn(target)
    await d.keychain.set(
      accountOf(target, item),
      JSON.stringify(storedFor(target, slot, secret, origins)),
    )
    if (!(await current(target, open))) return fail('cancelled')
    await writeIndex(target, {
      v: VERSION,
      items: [...index.items.filter((known) => known !== earlier), item],
      trash: earlier ? [...index.trash, earlier] : index.trash,
    })

    return done
  }

  return {
    async state(id: string): Promise<TotpState> {
      if (!d.secure()) return { state: 'unavailable' }
      try {
        const stored = await read(await d.who(), id)

        if (!stored) return { state: 'absent' }
        const login = await d.login(id)
        const { origins, revision } = stored

        return login.type === 'login' && login.revision === revision
          ? { state: 'configured', origins, revision }
          : { state: 'needs_confirmation', origins }
      } catch {
        return { state: 'unavailable' }
      }
    },

    /**
     * Reads the link once, keeps only the key and parameters, and replaces any earlier code of
     * the login. It saves for `target` only while `open()` and that account is still signed in.
     */
    save(
      target: TotpTarget,
      uri: string,
      domains: unknown,
      open: () => boolean,
    ): Promise<TotpResult> {
      return locked(async (): Promise<TotpResult> => {
        if (!d.secure() || !isLoginId(target.id)) return fail('unavailable')
        const origins = checkAllowedDomains(domains)
        let secret: TotpKey

        try {
          secret = parseTotpUri(uri)
        } catch (error) {
          if (error instanceof TotpError) return fail('invalid_uri')
          throw error
        }
        try {
          if (!origins.ok) return fail('invalid_origin')
          const refused = await loginAt(target.id, target.revision)

          if (refused) return fail(refused)
          if (!(await current(target, open))) return fail('cancelled')

          return await commit(target, secret, origins.origins, open)
        } catch {
          return fail('unavailable')
        } finally {
          secret.key.fill(0)
          await tidyQuietly(target)
        }
      })
    },

    /** The person confirms the code still belongs to the login at `revision`. */
    confirm(id: string, revision: number): Promise<TotpResult> {
      return locked(async (): Promise<TotpResult> => {
        if (!d.secure()) return fail('unavailable')
        try {
          const who = await d.who()
          const stored = await read(who, id)

          if (!stored) return fail('absent')
          const refused = await loginAt(id, revision)

          if (refused) return fail(refused)
          stillOn(who)
          // One write of the same item: on a failure it stays at the earlier revision.
          await d.keychain.set(
            accountOf(who, `${id}#${stored.slot}`),
            JSON.stringify({ ...stored, revision }),
          )

          return done
        } catch {
          return fail('unavailable')
        }
      })
    },

    /** Done once the index no longer names the login; a refused delete is retried later. */
    remove(id: string): Promise<TotpResult> {
      return locked(async (): Promise<TotpResult> => {
        if (!d.secure()) return fail('unavailable')
        try {
          await forget(await d.who(), id)

          return done
        } catch {
          return fail('unavailable')
        }
      })
    },

    /** Forgets the codes of logins gone from the Vault and retries refused deletes. Offline, keeps all. */
    async reconcile(): Promise<void> {
      await locked(async () => {
        if (!d.secure()) return
        // One session from the list to the last delete: a list read as anyone else forgets nothing.
        const session = await d.who()
        const listed = await d.listIds(session).catch(() => null)

        if (listed && (await current(session))) {
          const index = await readIndex(session)

          for (const id of index.items.map(idOf).filter((known) => !listed.includes(known))) {
            if (!(await current(session))) return
            await forget(session, id)
          }
        }
        if (await current(session)) await tidy(session)
      }).catch(() => null)
    },
  }
}

export type TotpStore = ReturnType<typeof createTotpStore>
