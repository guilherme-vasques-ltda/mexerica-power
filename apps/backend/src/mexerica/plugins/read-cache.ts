// The person's last read of a service, kept a short while on this replica (MEP-625): a quick
// return serves it instead of asking again, and a limit hit or a service failure serves it
// marked stale, so work already on screen never vanishes for a failed read. Only what was
// already handed to that person is kept, never a credential, and it goes with the connection.
import type { Scope } from './contract'

const FRESH = 30_000
const KEEP = 5 * 60_000
// After a failed read, the kept one is served without asking again for a little while.
const RETRY = 15_000

// Memory is bounded by size, in all and per person; the oldest go first.
export const READ_LIMITS = { total: 32 * 1024 * 1024, person: 4 * 1024 * 1024 }
const SWEEP = 30_000

type Entry = { value: object; at: number; bytes: number; user: string; failedAt?: number }

const reads = new Map<string, Entry>()
// A change made on a connection (send, stop, new credential) outdates reads already under way.
const generations = new Map<string, number>()
const used = { total: 0, byUser: new Map<string, number>() }
let swept = 0
const prefix = (scope: Scope, connection: string) =>
  `${JSON.stringify([scope.userId, connection]).slice(0, -1)  },`

export type Read<T> = T & { readAt: string; stale?: true }

function drop(key: string) {
  const entry = reads.get(key)

  if (!entry) return
  reads.delete(key)
  used.total -= entry.bytes
  const left = (used.byUser.get(entry.user) ?? 0) - entry.bytes

  if (left > 0) used.byUser.set(entry.user, left)
  else used.byUser.delete(entry.user)
}

/** Entries past their keep time go, so a gone account's reads never linger until pushed out. */
function sweep(now: number) {
  if (now >= swept && now - swept < SWEEP) return
  swept = now
  for (const [key, entry] of reads) if (now - entry.at >= KEEP) drop(key)
}

function keep(key: string, user: string, value: object, now: number) {
  const bytes = Buffer.byteLength(JSON.stringify(value))

  drop(key)
  if (bytes > READ_LIMITS.person) return
  // Oldest first, the person's own reads, then anyone's, until it fits under both limits.
  for (const [old, entry] of reads) {
    if ((used.byUser.get(user) ?? 0) + bytes <= READ_LIMITS.person) break
    if (entry.user === user) drop(old)
  }
  for (const old of reads.keys()) {
    if (used.total + bytes <= READ_LIMITS.total) break
    drop(old)
  }
  reads.set(key, { value, at: now, bytes, user })
  used.total += bytes
  used.byUser.set(user, (used.byUser.get(user) ?? 0) + bytes)
}

/** Serves a fresh read, else reads; when reading fails, the last one marked stale. */
export async function cachedRead<T extends object>(
  scope: Scope,
  connection: string,
  what: string,
  read: () => Promise<T>,
): Promise<Read<T>> {
  const start = prefix(scope, connection)
  const key = `${start + JSON.stringify(what)  }]`
  const now = Date.now()

  sweep(now)
  const hit = reads.get(key)

  if (hit && now - hit.at < FRESH)
    return { ...(hit.value as T), readAt: new Date(hit.at).toISOString() }
  if (hit?.failedAt && now - hit.failedAt < RETRY && now - hit.at < KEEP)
    return { ...(hit.value as T), readAt: new Date(hit.at).toISOString(), stale: true }
  const generation = generations.get(start) ?? 0

  try {
    const value = await read()

    if ((generations.get(start) ?? 0) === generation) keep(key, scope.userId, value, now)

    return { ...value, readAt: new Date(now).toISOString() }
  } catch (error) {
    if (!hit || now - hit.at >= KEEP) throw error
    hit.failedAt = now

    return { ...(hit.value as T), readAt: new Date(hit.at).toISOString(), stale: true }
  }
}

/** Drops the person's kept reads of a connection: on a change made there, or the connection gone. */
export function forgetReads(scope: Scope, connection: string) {
  const start = prefix(scope, connection)

  generations.set(start, (generations.get(start) ?? 0) + 1)
  if (generations.size > 5000) generations.delete(generations.keys().next().value!)
  for (const key of reads.keys()) if (key.startsWith(start)) drop(key)
}

export const readUsage = () => ({ entries: reads.size, bytes: used.total })
