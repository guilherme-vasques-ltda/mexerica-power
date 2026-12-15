import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { OutboxItem, OutboxLocation } from '../../src/mexerica/files/offline-outbox.ts'

type Scope = OutboxLocation & { hub: string }
type Codec = { seal(value: string): Buffer; open(bytes: Buffer): string }
const locks = new Map<string, Promise<unknown>>()
const maxEntries = 20
const maxText = 16_000

function scopedKey({ userId, hub, teamId, sessionId }: Scope) {
  return createHash('sha256')
    .update(JSON.stringify([userId, hub, teamId, sessionId]))
    .digest('hex')
}

function validItem(value: unknown): value is OutboxItem {
  if (typeof value !== 'object' || !value) return false
  const item = value as Partial<OutboxItem>

  return (
    typeof item.id === 'string' &&
    /^[0-9a-f-]{36}$/u.test(item.id) &&
    typeof item.text === 'string' &&
    item.text.length > 0 &&
    item.text.length <= maxText &&
    (item.state === 'offline' || item.state === 'unconfirmed')
  )
}

async function readItems(path: string, key: string, codec: Codec): Promise<OutboxItem[]> {
  let encoded: Buffer

  try {
    encoded = await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  try {
    const saved = JSON.parse(codec.open(encoded)) as { key?: unknown; items?: unknown }

    if (
      saved.key !== key ||
      !Array.isArray(saved.items) ||
      saved.items.length > maxEntries ||
      !saved.items.every(validItem)
    )
      throw new Error('Invalid offline draft record')

    return saved.items
  } catch {
    await rename(path, `${path}.quarantine.${randomUUID()}`)
    throw new Error('Offline draft recovery failed')
  }
}

export function offlineOutbox(root: string, codec: Codec) {
  function change<T>(
    scope: Scope,
    fn: (items: OutboxItem[]) => { result: T; dirty?: boolean },
  ): Promise<T> {
    const key = scopedKey(scope)
    const path = join(root, key)
    const action = (locks.get(path) ?? Promise.resolve())
      .catch(() => {})
      .then(async () => {
        const items = await readItems(path, key, codec)
        const { result, dirty } = fn(items)

        if (!dirty) return result
        if (!items.length) {
          await rm(path, { force: true })

          return result
        }
        await mkdir(root, { recursive: true, mode: 0o700 })
        const scratch = `${path}.${randomUUID()}`

        try {
          await writeFile(scratch, codec.seal(JSON.stringify({ key, items })), {
            mode: 0o600,
            flag: 'wx',
          })
          await rename(scratch, path)
        } finally {
          await rm(scratch, { force: true })
        }

        return result
      })

    locks.set(path, action)
    void action
      .finally(() => {
        if (locks.get(path) === action) locks.delete(path)
      })
      .catch(() => {})

    return action
  }

  return {
    list: (scope: Scope) => change(scope, (items) => ({ result: items })),
    enqueue: (scope: Scope, text: string) =>
      change(scope, (items) => {
        if (!text.trim() || text.length > maxText || items.length >= maxEntries)
          throw new Error('Message cannot be queued')
        const item: OutboxItem = { id: randomUUID(), text, state: 'offline' }

        items.push(item)

        return { result: item, dirty: true }
      }),
    claim: (scope: Scope, id: string) =>
      change(scope, (items) => {
        const first = items[0]

        if (first?.id !== id || first.state !== 'offline') return { result: null }
        first.state = 'unconfirmed'

        return { result: first, dirty: true }
      }),
    remove: (scope: Scope, id: string) =>
      change(scope, (items) => {
        const index = items.findIndex((item) => item.id === id)

        if (index >= 0) items.splice(index, 1)

        return { result: undefined, dirty: index >= 0 }
      }),
  }
}
