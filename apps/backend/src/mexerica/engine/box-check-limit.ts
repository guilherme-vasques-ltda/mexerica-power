export function limitBoxChecks(clock = Date.now) {
  const live = new Map<string, Promise<boolean>>()
  const counts = new Map<string, number>()
  let start = clock()

  return (id: string, check: () => Promise<boolean>) => {
    const existing = live.get(id)

    if (existing) return existing
    const now = clock()

    if (now < start || now - start >= 1000) {
      start = now
      counts.clear()
    }
    const count = counts.get(id) ?? 0

    if (count >= 8 || live.size >= 64) return Promise.resolve(false)
    counts.set(id, count + 1)
    const pending = check().finally(() => live.delete(id))

    live.set(id, pending)

    return pending
  }
}
