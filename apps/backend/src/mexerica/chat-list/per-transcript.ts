import type { AgentConversation } from '@/lib/agent/db/shared'

type Row = Pick<AgentConversation, 'userId' | 'sessionId' | 'teamId'> &
  Partial<Pick<AgentConversation, 'transcriptUpdatedAt' | 'messageCount'>>

// A short backstop for writes sharing the same millisecond. Hits never extend it.
const MAX_AGE = 30_000
const LIMIT = 5000

/** Cache only compact, viewer-independent results. Read all changed rows in one batch. */
export function perTranscript<T>(read: (rows: Row[]) => Promise<Map<string, T>>) {
  const kept = new Map<string, { stamp: number; count?: number; until: number; value: T }>()

  return async (rows: Row[]) => {
    const result = new Map<string, T>()
    const now = Date.now()
    const missing = rows.flatMap((row) => {
      const key = JSON.stringify([row.teamId, row.userId, row.sessionId])
      const stamp =
        row.transcriptUpdatedAt instanceof Date ? row.transcriptUpdatedAt.getTime() : NaN
      const hit = kept.get(key)

      if (!hit || hit.until <= now || hit.stamp !== stamp || hit.count !== row.messageCount)
        return [{ row, key, stamp }]
      result.set(row.sessionId, hit.value)
      kept.delete(key)
      kept.set(key, hit)

      return []
    })

    if (!missing.length) return result
    const fresh = await read(missing.map(({ row }) => row))

    for (const { row, key, stamp } of missing) {
      if (!fresh.has(row.sessionId)) continue
      const value = fresh.get(row.sessionId)!

      result.set(row.sessionId, value)
      if (!row.teamId || !Number.isFinite(stamp)) continue
      kept.delete(key)
      kept.set(key, { stamp, count: row.messageCount, until: now + MAX_AGE, value })
      if (kept.size > LIMIT) kept.delete(kept.keys().next().value!)
    }

    return result
  }
}
