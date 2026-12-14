// The person's last read of a service, kept a short while on this replica (MEP-625): a quick
// return serves it instead of asking again, and a limit hit or a service failure serves it
// marked stale, so work already on screen never vanishes for a failed read. Only what was
// already handed to that person is kept, never a credential, and it goes with the connection.
import type { Scope } from './contract'

const FRESH = 30_000
const KEEP = 5 * 60_000
// After a failed read, the kept one is served without asking again for a little while.
const RETRY = 15_000
const MAX = 500

type Entry = { value: object; at: number; failedAt?: number }

const reads = new Map<string, Entry>()
const prefix = (scope: Scope, connection: string) =>
  JSON.stringify([scope.userId, connection]).slice(0, -1) + ','

export type Read<T> = T & { readAt: string; stale?: true }

/** Serves a fresh read, else reads; when reading fails, the last one marked stale. */
export async function cachedRead<T extends object>(
  scope: Scope,
  connection: string,
  what: string,
  read: () => Promise<T>,
): Promise<Read<T>> {
  const key = prefix(scope, connection) + JSON.stringify(what) + ']'
  const now = Date.now()
  const hit = reads.get(key)

  if (hit && now - hit.at < FRESH)
    return { ...(hit.value as T), readAt: new Date(hit.at).toISOString() }
  if (hit?.failedAt && now - hit.failedAt < RETRY && now - hit.at < KEEP)
    return { ...(hit.value as T), readAt: new Date(hit.at).toISOString(), stale: true }
  try {
    const value = await read()

    reads.delete(key)
    if (reads.size >= MAX) reads.delete(reads.keys().next().value!)
    reads.set(key, { value, at: now })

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

  for (const key of reads.keys()) if (key.startsWith(start)) reads.delete(key)
}

export const readCount = () => reads.size
