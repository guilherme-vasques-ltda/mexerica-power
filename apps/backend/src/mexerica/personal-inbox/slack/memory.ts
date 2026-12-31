// Outside content and short-lived answers, in this process only: bounded and expiring.
export function memory<T>(ttlMs: number, max: number) {
  const kept = new Map<string, { value: T; until: number }>()

  return {
    get(key: string, now = Date.now()): T | undefined {
      const entry = kept.get(key)

      if (entry && entry.until > now) return entry.value
      kept.delete(key)

      return undefined
    },
    set(key: string, value: T, now = Date.now(), ttl = ttlMs) {
      kept.delete(key)
      kept.set(key, { value, until: now + ttl })
      if (kept.size > max) kept.delete(kept.keys().next().value!)
    },
    delete(key: string) {
      kept.delete(key)
    },
    /** Changes in place what is kept under every key that starts with this. */
    change(prefix: string, work: (value: T) => T) {
      for (const [key, entry] of kept) if (key.startsWith(prefix)) entry.value = work(entry.value)
    },
    /** Drops every key that starts with this. */
    forget(prefix: string) {
      for (const key of kept.keys()) if (key.startsWith(prefix)) kept.delete(key)
    },
    clear: () => kept.clear(),
  }
}
