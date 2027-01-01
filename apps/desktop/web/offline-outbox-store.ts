// Stands in for electron/mexerica/offline-outbox-store.ts: the messages that wait to go stay in this
// browser's storage, one entry per conversation. Each change reads and writes in one step, so two
// tabs never undo each other's.
import { MAX_BYTES, MAX_ENTRIES, readSend } from '../electron/mexerica/offline-outbox.ts'

import type { KeptSend, OfflineOutbox, OutboxScope } from '../electron/mexerica/offline-outbox.ts'

const PREFIX = 'mexerica-outbox:'
const keyOf = ({ hub, userId, teamId, sessionId }: OutboxScope) =>
  PREFIX + JSON.stringify([hub, userId, teamId, sessionId])
const keys = () => Object.keys(localStorage).filter((key) => key.startsWith(PREFIX))

function scopeOf(key: string): OutboxScope {
  const [hub, userId, teamId, sessionId] = JSON.parse(key.slice(PREFIX.length)) as string[]

  return { hub: hub!, userId: userId!, teamId: teamId!, sessionId: sessionId! }
}

function read(key: string): KeptSend[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')

    return Array.isArray(saved) ? saved.map(readSend).filter((send) => send !== null) : []
  } catch {
    return []
  }
}

function write(key: string, items: KeptSend[]) {
  const saved = JSON.stringify(items)

  if (saved.length > MAX_BYTES) throw new Error('Message cannot be queued')
  if (items.length) localStorage.setItem(key, saved)
  else localStorage.removeItem(key)
}

const store: OfflineOutbox = {
  async all({ hub, userId }) {
    return keys()
      .map((key) => ({ scope: scopeOf(key), items: read(key) }))
      .filter(
        ({ scope, items }) => scope.hub === hub && scope.userId === userId && items.length > 0,
      )
  },
  async ids() {
    return keys().flatMap((key) => read(key).map(({ id }) => id))
  },
  // Asked after any way out, also a session that ended by itself. Here `eraseOutbox` decides.
  eraseExcept: () => Promise.resolve(),
  async list(scope) {
    return read(keyOf(scope))
  },
  async enqueue(scope, send) {
    const items = read(keyOf(scope))

    if (items.some(({ id }) => id === send.id)) return
    if (items.length >= MAX_ENTRIES) throw new Error('Message cannot be queued')
    write(keyOf(scope), [...items, send])
  },
  async update(scope, id, values) {
    const items = read(keyOf(scope))
    const item = items.find((kept) => kept.id === id)

    if (!item) return false
    Object.assign(item, values)
    write(keyOf(scope), items)

    return true
  },
  async remove(scope, id) {
    write(
      keyOf(scope),
      read(keyOf(scope)).filter((item) => item.id !== id),
    )
  },
}

export const outboxRoot = () => '/web/outbox'
export const outboxStore = () => store

/** Signing out takes the messages along, before the page reloads; another account does too. */
export function eraseOutbox(exceptUserId?: string) {
  for (const key of keys()) if (scopeOf(key).userId !== exceptUserId) localStorage.removeItem(key)
}
