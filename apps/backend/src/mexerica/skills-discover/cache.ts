/** A small in-memory cache with a time to live, oldest entries dropped first. */
export function ttlCache<T>(ttlMs: number, max: number) {
  const entries = new Map<string, { value: T; until: number }>()

  return {
    get(key: string, now = Date.now()): T | undefined {
      const entry = entries.get(key)

      if (!entry) return undefined
      if (entry.until <= now) {
        entries.delete(key)

        return undefined
      }

      return entry.value
    },
    set(key: string, value: T, now = Date.now()) {
      entries.delete(key)
      entries.set(key, { value, until: now + ttlMs })
      if (entries.size > max) {
        const oldest = entries.keys().next().value

        if (oldest !== undefined) entries.delete(oldest)
      }
    },
    clear() {
      entries.clear()
    },
  }
}
