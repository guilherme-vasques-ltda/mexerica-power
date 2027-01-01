// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The saved requests of each account: one sealed file. Unlike a kept copy it cannot be fetched
// again, so a file that cannot be read stays where it is until the person starts over.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { isSavedRequest } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

import { nameProblem } from './names.ts'
import { unsavable } from './savable.ts'

import type {
  SavedRequest,
  SavedState,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'

export type SavedCodec = { seal(value: string): Buffer; open(bytes: Buffer): string }
export type Saved = { vault: SavedState['vault']; list: SavedRequest[] }
export const MAX_SAVED = 100

const nameOf = (account: string) => createHash('sha256').update(account).digest('hex')

/** What this version can read and may run. The rest stays in the file as it is. */
const listed = (entry: unknown): entry is SavedRequest =>
  isSavedRequest(entry) && nameProblem(entry.name) !== 'secret' && !unsavable(entry.steps)

/** `codec` is null on a computer with no password vault: nothing is read or saved there. */
export function savedStore(root: string, codec: () => SavedCodec | null) {
  const turns = new Map<string, Promise<unknown>>()

  function inTurn<T>(name: string, work: (path: string) => Promise<T>): Promise<T> {
    const turn = (turns.get(name) ?? Promise.resolve())
      .catch(() => {})
      .then(() => work(join(root, name)))

    turns.set(name, turn)

    return turn
  }

  /** The entries of the file, or null when it is not one this account wrote whole. */
  async function open(path: string, account: string, vault: SavedCodec): Promise<unknown[] | null> {
    let sealed: Buffer

    try {
      sealed = await readFile(path)
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? [] : null
    }
    try {
      const saved = JSON.parse(vault.open(sealed)) as { account?: unknown; requests?: unknown }

      return saved.account === account && Array.isArray(saved.requests) ? saved.requests : null
    } catch {
      return null
    }
  }

  return {
    read(account: string): Promise<Saved> {
      return inTurn(nameOf(account), async (path) => {
        const vault = codec()

        if (!vault) return { vault: 'none', list: [] }
        const entries = await open(path, account, vault)

        return entries
          ? { vault: 'ready', list: entries.filter(listed) }
          : { vault: 'unreadable', list: [] }
      })
    },

    /**
     * Puts, replaces or (with null) removes one request. `allowed` runs right before the write and
     * throws once the account left. False when nothing could be written.
     */
    write(account: string, allowed: () => void, id: string, request: SavedRequest | null) {
      return inTurn(nameOf(account), async (path) => {
        const vault = codec()
        const entries = vault && (await open(path, account, vault))

        if (!vault || !entries) return false
        const at = entries.findIndex((entry) => (entry as { id?: unknown } | null)?.id === id)

        if (request) {
          if (!listed(request) || (at < 0 && entries.length >= MAX_SAVED)) return false
          if (at < 0) entries.push(request)
          else entries[at] = request
        } else if (at >= 0) entries.splice(at, 1)
        allowed()
        await mkdir(root, { recursive: true, mode: 0o700 })
        const scratch = `${path}.${randomUUID()}`

        try {
          await writeFile(scratch, vault.seal(JSON.stringify({ account, requests: entries })), {
            mode: 0o600,
            flag: 'wx',
          })
          allowed()
          await rename(scratch, path)
        } finally {
          await rm(scratch, { force: true })
        }

        return true
      })
    },

    /** Only on the person's word: "start over". */
    erase: (account: string) => inTurn(nameOf(account), (path) => rm(path, { force: true })),
  }
}

export type SkybergaSavedStore = ReturnType<typeof savedStore>
