// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { apiUrl, saveBackend, useAccount } from '../api-endpoint.ts'
import { CLI_CONFIG_PATH, DESKTOP_CONFIG_PATH } from '../cli-config-path.ts'
import { savedAs, signInFile, signIns } from '../mexerica/unnamed-sign-in.ts'

import {
  AccountUnavailableError,
  accountKey,
  normalizedApi,
  stored,
  summaries,
  waiting,
} from './accounts.ts'
import { keychainItems } from './keychain-items.ts'
import { adoptLegacySignIn } from './legacy-adopt.ts'
import { keychainStore, secureStorageEnabled } from './token-store.ts'
import { readYaml, writeYaml } from './yaml-file.ts'

import type { UserInfo } from '../auth-status.ts'
import type { AccountSummary, StoredAccount } from './accounts.ts'
import type { TokenStore } from './token-store.ts'
import type { Named } from '../mexerica/unnamed-sign-in.ts'

export type Config = {
  /** Resolved by `readConfig` from the keychain; on disk only without one. */
  token?: string
  /** The keychain item holding the token, when it is there (token-store.ts). */
  keychainAccount?: string
  user?: string
  username?: string
  // Full identity from the last successful /auth/me, so a transient failure at
  // startup can keep the session alive instead of looking like a logout.
  userInfo?: UserInfo
  /** The backend that issued the token. */
  api?: string
  /** The other signed-in accounts (accounts.ts). */
  accounts?: StoredAccount[]
}

type ConfigFileDeps = {
  path: string
  store: TokenStore
  secure: () => boolean
  apiUrl: () => string
  /** The account now signed in, with its backend, in memory. */
  onAccount: (api: string, token: string | null, userId: string | null) => void
  /** Saves the backend for the next launch and the CLI; throws if it cannot. */
  saveBackend: (api: string) => void
  /** The CLI's cli.yaml, which this app shared before it had its own file. */
  legacyPath?: string
}

const keyOf = (account: Named) => accountKey(account.api, account.userInfo)

/** This app's sign-in file, with its token in the keychain where there is one. */
export function configFile(deps: ConfigFileDeps) {
  const currentApi = () => normalizedApi(deps.apiUrl())

  const { forget, tokenOf, intoKeychain } = keychainItems(deps.store, deps.secure, deps.path)

  // Every read and write of the file runs one at a time, each from the file as
  // its turn finds it: a read that moves a plaintext token to the keychain can
  // then never land after, and undo, a sign-out or a newer sign-in.
  let queue: Promise<unknown> = Promise.resolve()

  function inTurn<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task)

    queue = run.catch(() => null)

    return run
  }

  /**
   * The file as this turn finds it, for the backend then in use. Reading
   * changes nothing, and what a task decides it decides from this one reading:
   * an account's backend is the one saved with it, never the one in use later.
   */
  async function signInsNow() {
    const file = await readYaml<Config>(deps.path)
    const api = currentApi()

    return { api, missing: file === null, ...signIns(file, api) }
  }

  type Now = Awaited<ReturnType<typeof signInsNow>>

  // Every write of the file: a sign-in set aside stays as it was.
  const write = (now: Now, active: StoredAccount | null, others: StoredAccount[]) =>
    writeYaml(deps.path, signInFile(active, others, now.setAside))

  // A keychain item named by a sign-in saved with no backend is never removed.
  const drop = async (now: Now, item: string | undefined) => {
    if (!now.holds(item)) await forget(item)
  }

  /** Makes `cfg` the active account (none without a token); one signed in before it waits. */
  async function save(cfg: Config, from?: Now): Promise<void> {
    const now = from ?? (await signInsNow())
    const { api, active: previous } = now

    // A token stays with the backend that issued it; it is never relabelled,
    // so every sign-in names that backend.
    if (cfg.token) savedAs(cfg, api)
    // One item per user and backend, so a dev backend's sign-in never replaces Nuphos Cloud's.
    const key = accountKey(api, cfg.userInfo)
    const active: Config = { ...stored(cfg, api), api, keychainAccount: undefined }
    const others = cfg.token ? waiting(now.waiting, previous, key, api) : now.waiting

    // Never into an item a sign-in saved with no backend names: the new one
    // takes the next name, which the file records, and its key stays the same.
    if (cfg.token && deps.secure())
      await intoKeychain(active, now.itemFor(key), cfg.token, previous?.keychainAccount)
    // A sign-in that now waits in the list keeps its item.
    const kept = others.some((a) => a.keychainAccount === previous?.keychainAccount)

    if (previous?.keychainAccount !== active.keychainAccount && !kept)
      await drop(now, previous?.keychainAccount)
    await write(now, cfg.token ? active : null, others)
    deps.onAccount(api, cfg.token ?? null, cfg.userInfo?.id ?? null)
  }

  /** Makes a waiting account the active one, on its own backend. */
  async function switchTo(key: string): Promise<void> {
    const now = await signInsNow()
    const { api, active: previous } = now
    const target = now.waiting.find((a) => keyOf(a) === key)

    // Already the one in use, as when two windows ask at once: nothing to do.
    if (!target && previous && keyOf(previous) === key && (await tokenOf(previous))) return
    if (!target) throw new AccountUnavailableError('That account is not signed in on this computer')
    const token = await tokenOf(target)

    if (!token) throw new AccountUnavailableError('Sign in to that account again')
    const rest = waiting(now.waiting, previous, key, api)
    const to = target.api
    const moves = normalizedApi(to) !== api

    // Two files change: the backend first, so a failure there changes nothing,
    // and back again if the account file then fails. A crash in between leaves
    // an account of another backend active in the file, which no read uses.
    if (moves) deps.saveBackend(to)
    try {
      await write(now, target, rest)
    } catch (e) {
      if (moves) deps.saveBackend(api)
      throw e
    }
    deps.onAccount(to, token, target.userInfo?.id ?? null)
  }

  /** A waiting account's backend and token, to ask its own backend on its behalf. */
  async function credentialsOf(key: string): Promise<{ api: string; token: string } | null> {
    const target = (await signInsNow()).waiting.find((a) => keyOf(a) === key)
    const token = target ? await tokenOf(target) : null

    return target && token ? { api: target.api, token } : null
  }

  /** Signs a waiting account out of this app; its token is returned to end it on its backend. */
  async function forgetAccount(key: string): Promise<{ api: string; token: string } | null> {
    const now = await signInsNow()
    const target = now.waiting.find((a) => keyOf(a) === key)

    if (!target) return null
    const token = await tokenOf(target)

    await write(
      now,
      now.active,
      now.waiting.filter((a) => a !== target),
    )
    await drop(now, target.keychainAccount)

    return token ? { api: target.api, token } : null
  }

  /**
   * Signs the active account out, in memory at once. Which account that is,
   * and its token to end on its backend, are read in the same turn that
   * removes it, so a switch queued before it cannot make the two differ. If
   * the file keeps the sign-in after all, memory follows it rather than pretend.
   */
  async function signOut(): Promise<{ api: string; token: string } | null> {
    deps.onAccount(currentApi(), null, null)
    try {
      return await inTurn(async () => {
        const now = await signInsNow()
        const token = now.active ? await tokenOf(now.active) : null

        await save({}, now)

        return now.active && token ? { api: now.active.api, token } : null
      })
    } catch (e) {
      const kept = await inTurn(load)

      if (kept.token && kept.api) deps.onAccount(kept.api, kept.token, kept.userInfo?.id ?? null)
      throw e
    }
  }

  /** Signs every account out of this app in one turn; their tokens are returned to end them. */
  async function forgetAll(): Promise<{ api: string; token: string }[]> {
    const now = await signInsNow()
    const all = [...(now.active ? [now.active] : []), ...now.waiting]
    const ended = await Promise.all(all.map(async (a) => ({ api: a.api, token: await tokenOf(a) })))

    await write(now, null, [])
    for (const account of all) await drop(now, account.keychainAccount)
    deps.onAccount(now.api, null, null)

    return ended.filter((e): e is { api: string; token: string } => e.token !== null)
  }

  /** Moves the file's active account, issued by `api` and no longer in use, to the list. */
  async function park(api: string): Promise<void> {
    const now = await signInsNow()

    if (now.parks && normalizedApi(api) !== now.api) await write(now, null, now.waiting)
  }

  async function list(): Promise<AccountSummary[]> {
    const now = await signInsNow()

    return summaries(now.active, now.waiting, now.api)
  }

  async function load(): Promise<Config> {
    const now = await signInsNow()

    if (now.missing) {
      const adopted = adoptLegacySignIn({ ...deps, api: now.api, save })

      return (await adopted.catch(() => null)) ?? {}
    }
    // Only the account the backend in use issued is read. One another backend
    // issued waits, still signed in there, and one saved with no backend is
    // used nowhere: neither is written, nor its keychain item read, here.
    const cfg = now.active

    if (!cfg) return {}
    // A token in the file is read as it is: it moves to the keychain when the
    // sign-in is next saved (me.ts, once the backend confirms it), never on a
    // read. One in the keychain is read by the packaged app only; locked or
    // denied, the account is signed out for now, without forgetting the sign-in.
    const token = await tokenOf(cfg)

    return token ? { ...cfg, token } : cfg
  }

  return {
    read: () => inTurn(load),
    write: async (cfg: Config) => {
      if (cfg.token) return inTurn(() => save(cfg))
      await signOut()
    },
    signOut,
    /**
     * Runs `task` in the file's turn only if `isCurrent` still holds when the
     * turn comes, so work begun as one account never commits after another
     * took over. `null` when it did not run; `save` writes without queueing.
     */
    commitIf: <T>(
      isCurrent: () => boolean,
      task: (save: (cfg: Config) => Promise<void>) => Promise<T>,
    ): Promise<T | null> => inTurn(async () => (isCurrent() ? await task(save) : null)),
    switchTo: (key: string) => inTurn(() => switchTo(key)),
    forgetAccount: (key: string) => inTurn(() => forgetAccount(key)),
    forgetAll: () => inTurn(forgetAll),
    credentialsOf: (key: string) => inTurn(() => credentialsOf(key)),
    park: (api: string) => inTurn(() => park(api)),
    list: () => inTurn(list),
  }
}

const defaultConfigFile = configFile({
  path: DESKTOP_CONFIG_PATH,
  legacyPath: CLI_CONFIG_PATH,
  store: keychainStore,
  secure: () => secureStorageEnabled(),
  apiUrl,
  onAccount: useAccount,
  saveBackend,
})

export const readConfig = defaultConfigFile.read
export const writeConfig = defaultConfigFile.write
export const commitConfigIf = defaultConfigFile.commitIf
export const switchAccountConfig = defaultConfigFile.switchTo
export const forgetAccountConfig = defaultConfigFile.forgetAccount
export const forgetAllAccountConfigs = defaultConfigFile.forgetAll
export const signOutConfig = defaultConfigFile.signOut
export const accountCredentials = defaultConfigFile.credentialsOf
export const listAccountConfigs = defaultConfigFile.list
export const parkAccountConfig = defaultConfigFile.park
