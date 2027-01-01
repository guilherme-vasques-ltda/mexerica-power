// The copy of the Chats this computer shows before the server answers: one encrypted file per
// account and backend. A file that cannot be read is deleted, never set aside.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { emptyRecord, KEPT_MS, pruned } from './record.ts'

import type { KeptRecord } from './record.ts'

export type KeptOwner = { hub: string; userId: string }
type Codec = { seal(value: string): Buffer; open(bytes: Buffer): string }

const nameOf = ({ hub, userId }: KeptOwner) =>
  createHash('sha256')
    .update(JSON.stringify([userId, hub]))
    .digest('hex')

export function keptChatsStore(root: string, codec: Codec, now: () => number = Date.now) {
  const turns = new Map<string, Promise<unknown>>()

  function inTurn<T>(name: string, work: (path: string) => Promise<T>): Promise<T> {
    const turn = (turns.get(name) ?? Promise.resolve())
      .catch(() => {})
      .then(() => work(join(root, name)))

    turns.set(name, turn)

    return turn
  }

  async function open(path: string, name: string): Promise<KeptRecord> {
    let sealed: Buffer

    try {
      sealed = await readFile(path)
    } catch {
      return emptyRecord()
    }
    try {
      const saved = JSON.parse(codec.open(sealed)) as { name?: unknown } & KeptRecord

      if (saved.name !== name || !Array.isArray(saved.chats) || typeof saved.lists !== 'object')
        throw new Error('Not this account')

      return pruned({ lists: saved.lists, chats: saved.chats }, now())
    } catch {
      await rm(path, { force: true })

      return emptyRecord()
    }
  }

  return {
    read: (owner: KeptOwner) => inTurn(nameOf(owner), (path) => open(path, nameOf(owner))),

    /** `allowed` runs in the file's turn, right before the write: it throws once the account left. */
    change(owner: KeptOwner, allowed: () => void, edit: (record: KeptRecord) => KeptRecord | null) {
      const name = nameOf(owner)

      return inTurn(name, async (path) => {
        const edited = edit(await open(path, name))

        if (!edited) return
        const next = pruned(edited, now())

        allowed()
        if (!next.chats.length && !Object.keys(next.lists).length) {
          await rm(path, { force: true })

          return
        }
        await mkdir(root, { recursive: true, mode: 0o700 })
        const scratch = `${path}.${randomUUID()}`

        try {
          await writeFile(scratch, codec.seal(JSON.stringify({ name, ...next })), {
            mode: 0o600,
            flag: 'wx',
          })
          allowed()
          await rename(scratch, path)
        } finally {
          await rm(scratch, { force: true })
        }
      })
    },

    erase: (owner: KeptOwner) => inTurn(nameOf(owner), (path) => rm(path, { force: true })),

    /** Deletes every file that is not of one of these accounts, or that nobody confirmed in time. */
    async eraseExcept(owners: KeptOwner[]) {
      const stay = new Set(owners.map(nameOf))

      for (const file of await readdir(root).catch(() => [] as string[])) {
        const name = file.split('.')[0]!

        await inTurn(name, async () => {
          const path = join(root, file)
          const old = async () => Math.abs(now() - (await stat(path)).mtimeMs) >= KEPT_MS

          if (!stay.has(name) || (await old().catch(() => false))) await rm(path, { force: true })
        })
      }
    },
  }
}

export type KeptChatsStore = ReturnType<typeof keptChatsStore>
