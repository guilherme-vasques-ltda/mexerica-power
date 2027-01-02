import { useEffect, useState } from 'react'

/** When each wait was first seen on this device: one count for everything the waiting line shows. */
const started = new Map<string, number>()
const KEPT = 200

export function waitStartedAt(key: string, now = Date.now()): number {
  const since = started.get(key)

  if (since !== undefined) return since
  // A Map keeps insertion order, so the first key is the oldest.
  if (started.size >= KEPT) started.delete(started.keys().next().value!)
  started.set(key, now)

  return now
}

export function endWait(key: string): void {
  started.delete(key)
}

/** Time still to wait before the wait that began at `since` has lasted `ms`. */
export function waitLeft(since: number, ms: number, now = Date.now()): number {
  // A clock set back never makes the wait longer than it was asked to be.
  return Math.min(ms, Math.max(0, since + ms - now))
}

/**
 * True once the wait named `key` has lasted `ms`. Leaving the conversation and coming
 * back keeps the count; the wait ending starts it over. Everything on one waiting line
 * passes the same `waiting`, and narrows the result for itself. `began` is when the
 * answer was asked for, where that is known: the count survives a reload.
 */
export function useWaitedFor(key: string, waiting: boolean, ms: number, began?: number): boolean {
  const [due, setDue] = useState<string | null>(null)

  useEffect(() => {
    if (!waiting) {
      endWait(key)

      return
    }
    // A start in the future is another clock's; count from now instead.
    const since = waitStartedAt(key, Math.min(began ?? Infinity, Date.now()))
    const timer = setTimeout(() => setDue(key), waitLeft(since, ms))

    return () => {
      clearTimeout(timer)
      setDue(null)
    }
  }, [key, waiting, ms, began])

  return waiting && due === key
}
