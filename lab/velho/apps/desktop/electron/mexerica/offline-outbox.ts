// Messages kept on this device until the server takes them (MEP-725): one encrypted file per
// conversation, readable only as the account, backend, team and conversation that wrote it.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { OutboxMessage, OutboxRequest } from '../../shared/mexerica/offline-outbox.ts'
import type { TransferSlot } from '../fileTransfer/types.ts'

export type OutboxScope = { hub: string; userId: string; teamId: string; sessionId: string }

export type KeptFile = {
  path: string
  name: string
  size: number
  contentType: string | null
  /** A folder, or picks one transfer cannot carry apart: how many files its archive holds. */
  archiveEntryCount?: number
  /** Its place on the server, to go on from the parts already there. */
  transfer?: TransferSlot
}

export type KeptSend = {
  id: string
  state: 'offline' | 'unconfirmed' | 'failed'
  createdAt: number
  message: OutboxMessage
  request: OutboxRequest
  first: boolean
  files: KeptFile[]
  /** It left this device at least once, so it may have arrived. */
  sent?: boolean
  /** How many times in a row the AI could not take it yet. */
  busy?: number
}

type Codec = { seal(value: string): Buffer; open(bytes: Buffer): string }
type Saved = { key: string; scope?: OutboxScope; items: KeptSend[] }

const locks = new Map<string, Promise<unknown>>()

export const MAX_ENTRIES = 20
export const MAX_BYTES = 2 * 1024 * 1024
const FILE = /^[0-9a-f]{64}$/u
const QUARANTINED = /^[0-9a-f]{64}\.quarantine\./u

function scopedKey({ userId, hub, teamId, sessionId }: OutboxScope) {
  return createHash('sha256')
    .update(JSON.stringify([userId, hub, teamId, sessionId]))
    .digest('hex')
}

export const messageText = (message: OutboxMessage) =>
  message.parts
    .flatMap((part) => {
      const { type, text } = part as { type?: unknown; text?: unknown }

      return type === 'text' && typeof text === 'string' ? [text] : []
    })
    .join('\n\n')

/** A record as this version writes it; one from before files were kept held only its text. */
export function readSend(value: unknown): KeptSend | null {
  if (typeof value !== 'object' || !value) return null
  const item = value as Partial<KeptSend> & { text?: unknown }
  const known = item.state === 'offline' || item.state === 'unconfirmed' || item.state === 'failed'

  if (typeof item.id !== 'string' || !/^[\w-]{1,128}$/u.test(item.id) || !known) return null
  if (typeof item.text === 'string')
    return {
      id: item.id,
      state: item.state!,
      sent: item.state === 'unconfirmed',
      createdAt: Date.now(),
      message: { id: item.id, role: 'user', parts: [{ type: 'text', text: item.text }] },
      request: {},
      first: false,
      files: [],
    }

  return Array.isArray(item.message?.parts) &&
    Array.isArray(item.files) &&
    typeof item.createdAt === 'number'
    ? (item as KeptSend)
    : null
}

async function readSaved(path: string, key: string, codec: Codec): Promise<Saved> {
  let encoded: Buffer

  try {
    encoded = await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { key, items: [] }
    throw error
  }
  try {
    const saved = JSON.parse(codec.open(encoded)) as { key?: unknown; items?: unknown }
    const items = Array.isArray(saved.items) ? saved.items.map(readSend) : [null]

    if (saved.key !== key || items.length > MAX_ENTRIES || items.includes(null))
      throw new Error('Invalid offline draft record')

    return { ...(saved as Saved), items: items as KeptSend[] }
  } catch {
    await rename(path, `${path}.quarantine.${randomUUID()}`)
    throw new Error('Offline draft recovery failed')
  }
}

export function offlineOutbox(root: string, codec: Codec) {
  function locked<T>(key: string, work: (path: string) => Promise<T>): Promise<T> {
    const path = join(root, key)
    const action = (locks.get(path) ?? Promise.resolve()).catch(() => {}).then(() => work(path))

    locks.set(path, action)
    void action
      .finally(() => {
        if (locks.get(path) === action) locks.delete(path)
      })
      .catch(() => {})

    return action
  }

  function change<T>(
    scope: OutboxScope,
    fn: (items: KeptSend[]) => { result: T; dirty?: boolean },
  ): Promise<T> {
    const { hub, userId, teamId, sessionId } = scope
    const key = scopedKey(scope)

    return locked(key, async (path) => {
      const { items, scope: named } = await readSaved(path, key, codec)
      const { result, dirty } = fn(items)

      // A file from before this version names no scope; written again, `all` finds it.
      if (!dirty && (named || !items.length)) return result
      if (!items.length) {
        await rm(path, { force: true })

        return result
      }
      const saved = JSON.stringify({ key, scope: { hub, userId, teamId, sessionId }, items })

      if (saved.length > MAX_BYTES) throw new Error('Message cannot be queued')
      await mkdir(root, { recursive: true, mode: 0o700 })
      const scratch = `${path}.${randomUUID()}`

      try {
        await writeFile(scratch, codec.seal(saved), { mode: 0o600, flag: 'wx' })
        await rename(scratch, path)
      } finally {
        await rm(scratch, { force: true })
      }

      return result
    })
  }

  /** Every conversation with messages kept as this account on this backend. */
  async function all({ hub, userId }: Pick<OutboxScope, 'hub' | 'userId'>) {
    const names = await readdir(root).catch(() => [] as string[])
    const queues: { scope: OutboxScope; items: KeptSend[] }[] = []

    for (const key of names.filter((name) => FILE.test(name))) {
      const saved = await locked(key, (path) => readSaved(path, key, codec)).catch(() => null)

      if (saved?.scope?.hub === hub && saved.scope.userId === userId && saved.items.length)
        queues.push({ scope: saved.scope, items: saved.items })
    }

    return queues
  }

  return {
    all,
    /** Every message kept here, whoever wrote it; null when a record cannot be read now. */
    async ids() {
      const names = await readdir(root).catch(() => [] as string[])
      const kept: string[] = []

      for (const key of names.filter((name) => FILE.test(name))) {
        const saved = await locked(key, (path) => readSaved(path, key, codec)).catch(() => null)

        if (!saved) return null
        kept.push(...saved.items.map(({ id }) => id))
      }

      return kept
    },
    /** Signing out takes with it the messages of whoever is no longer signed in here, and every
     *  unreadable record: it no longer says whose it is, and nothing reads it again. */
    async eraseExcept(signedIn: (account: Pick<OutboxScope, 'hub' | 'userId'>) => boolean) {
      const names = await readdir(root).catch(() => [] as string[])

      for (const key of names.filter((name) => FILE.test(name)))
        await locked(key, async (path) => {
          const { scope } = await readSaved(path, key, codec)

          if (!scope || !signedIn(scope)) await rm(path, { force: true })
        }).catch(() => {})
      for (const name of await readdir(root).catch(() => [] as string[]))
        if (QUARANTINED.test(name)) await rm(join(root, name), { force: true })
    },
    list: (scope: OutboxScope) => change(scope, (items) => ({ result: items })),
    enqueue: (scope: OutboxScope, send: KeptSend) =>
      change(scope, (items) => {
        // The same message kept twice is one message.
        if (items.some(({ id }) => id === send.id)) return { result: undefined }
        if (items.length >= MAX_ENTRIES) throw new Error('Message cannot be queued')
        items.push(send)

        return { result: undefined, dirty: true }
      }),
    /** False when the message is no longer kept: its person cancelled it meanwhile. */
    update: (scope: OutboxScope, id: string, values: Partial<KeptSend>) =>
      change(scope, (items) => {
        const item = items.find((kept) => kept.id === id)

        if (item) Object.assign(item, values)

        return { result: Boolean(item), dirty: Boolean(item) }
      }),
    remove: (scope: OutboxScope, id: string) =>
      change(scope, (items) => {
        const index = items.findIndex((item) => item.id === id)

        if (index >= 0) items.splice(index, 1)

        return { result: undefined, dirty: index >= 0 }
      }),
  }
}

export type OfflineOutbox = ReturnType<typeof offlineOutbox>
