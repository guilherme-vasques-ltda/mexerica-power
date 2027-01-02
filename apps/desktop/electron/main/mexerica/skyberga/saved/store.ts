// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A list each account keeps on this computer, in one file locked with the password vault of the
// system: saved requests, or notes for apps. Nothing is used from a file this app did not write, that
// was cut or is of another account.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { isSavedList } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { record } from '../../../../../shared/mexerica/json-shape.ts'

/** Null on a computer with no password vault: there, nothing is saved. */
export type Vault = { seal: (text: string) => Buffer; open: (bytes: Buffer) => string } | null
type Kept<T> = { vault: 'ready' | 'none' | 'unreadable'; list: T[] }

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

export function createLockedStore<T>(
  root: string,
  vault: () => Vault,
  isList: (value: unknown) => value is T[],
) {
  let turn: Promise<unknown> = Promise.resolve()
  const pathOf = (account: string) => join(root, hash(account))
  /** What is locked names the account, and carries a sum that a changed file no longer matches. */
  const sumOf = (account: string, list: unknown) => hash(JSON.stringify([account, list]))

  async function load(account: string): Promise<Kept<T>> {
    const lock = vault()

    if (!lock) return { vault: 'none', list: [] }
    let bytes: Buffer

    try {
      bytes = await readFile(pathOf(account))
    } catch (error) {
      return { vault: missing(error) ? 'ready' : 'unreadable', list: [] }
    }
    try {
      const saved = record(JSON.parse(lock.open(bytes)))
      const list = saved?.list

      if (saved?.account !== account || !isList(list) || saved.sum !== sumOf(account, list))
        return { vault: 'unreadable', list: [] }

      return { vault: 'ready', list }
    } catch {
      return { vault: 'unreadable', list: [] }
    }
  }

  async function write(account: string, list: T[]) {
    const lock = vault()

    if (!lock) return
    await mkdir(root, { recursive: true, mode: 0o700 })
    const path = pathOf(account)
    const scratch = `${path}.${randomUUID()}`

    try {
      await writeFile(
        scratch,
        lock.seal(JSON.stringify({ account, list, sum: sumOf(account, list) })),
        { mode: 0o600, flag: 'wx' },
      )
      await rename(scratch, path)
    } finally {
      await rm(scratch, { force: true })
    }
  }

  function inTurn<R>(work: () => Promise<R>): Promise<R> {
    const next = turn.then(work)

    turn = next.catch(() => {})

    return next
  }

  return {
    read: (account: string) => inTurn(() => load(account)),
    /** False when the file cannot be changed: what is there is never written over. */
    change: (account: string, edit: (list: T[]) => T[]) =>
      inTurn(async () => {
        const saved = await load(account)

        if (saved.vault !== 'ready') return false
        await write(account, edit(saved.list))

        return true
      }),
    /** Whose files are here. One that cannot be opened tells nothing, and stays. */
    accounts: () =>
      inTurn(async () => {
        const lock = vault()
        const names = lock ? await readdir(root).catch(() => []) : []
        const found: string[] = []

        for (const name of names) {
          try {
            const account = record(
              JSON.parse(lock!.open(await readFile(join(root, name)))),
            )?.account

            if (typeof account === 'string' && hash(account) === name) found.push(account)
          } catch {
            // Cut, changed or of another computer.
          }
        }

        return found
      }),
    /** The person chose to begin again, or the account is no more. */
    erase: (account: string) =>
      inTurn(async () => {
        const name = hash(account)
        // Also what a write that was cut left beside it.
        const names = (await readdir(root).catch(() => [])).filter(
          (one) => one === name || one.startsWith(`${name}.`),
        )

        for (const one of names) await rm(join(root, one), { force: true })
      }),
  }
}

export type LockedStore<T> = ReturnType<typeof createLockedStore<T>>

export const createSavedStore = (root: string, vault: () => Vault) =>
  createLockedStore(root, vault, isSavedList)

export type SkybergaSavedStore = ReturnType<typeof createSavedStore>
