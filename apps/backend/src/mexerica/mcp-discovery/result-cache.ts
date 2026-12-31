import { randomUUID } from 'node:crypto'

import { ORDINARY_REPLY_LIMIT } from './ordinary-reply'

import type { LiveCatalogCall } from './dispatch'

const MAX_ENTRIES = 64
const MAX_BYTES = 2 * 1024 * 1024

type Source = Pick<LiveCatalogCall, 'target' | 'policyRevision'>
export type CachedResult = {
  source: Source
  json: string
  warning: boolean
}
type Entry = CachedResult & {
  grant: object
  expires: number
  size: number
  timer: ReturnType<typeof setTimeout>
}

export function createResultCache(now: () => number) {
  const entries = new Map<string, Entry>()
  let bytes = 0

  function remove(id: string) {
    const entry = entries.get(id)

    if (!entry) return
    clearTimeout(entry.timer)
    bytes -= entry.size
    entries.delete(id)
  }

  return {
    put(grant: object, expires: number, result: CachedResult) {
      const size = Buffer.byteLength(result.json)

      if (size > ORDINARY_REPLY_LIMIT || expires <= now()) return
      for (const [id, entry] of entries) if (entry.expires <= now()) remove(id)
      for (const id of entries.keys()) {
        if (entries.size < MAX_ENTRIES && bytes + size <= MAX_BYTES) break
        remove(id)
      }
      const id = randomUUID()

      const timer = setTimeout(() => remove(id), Math.max(0, expires - now()))

      timer.unref()
      entries.set(id, { ...result, grant, expires, size, timer })
      bytes += size

      return id
    },
    get(id: string, grant: object) {
      const entry = entries.get(id)

      if (entry?.grant === grant && entry.expires > now()) return entry
    },
  }
}
