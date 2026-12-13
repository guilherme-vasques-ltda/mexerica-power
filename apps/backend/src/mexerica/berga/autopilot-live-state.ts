// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { localQueues, pendingKey, tryRedis } from '@/lib/agent/pending-messages'
import { conversationTurnInFlight } from '@/lib/agent/run-admission'
import { activeRunKey } from '@/lib/agent/run-store/shared'
import { withRedis } from '@/lib/redis'

export type LiveState = 'idle' | 'busy' | 'unavailable'

function parseActiveRunEntry(entry: unknown): LiveState {
  if (!Array.isArray(entry) || entry.length !== 2 || entry[0] !== null) return 'unavailable'
  const fields: unknown = entry[1]

  if (!Array.isArray(fields) || fields.length !== 1) return 'unavailable'
  const streamId: unknown = fields[0]

  if (streamId === null) return 'idle'
  if (typeof streamId === 'string' && streamId.length > 0) return 'busy'

  return 'unavailable'
}

/** Strict shared-run check: distinguishes confirmed idle, confirmed busy and Redis failure. */
export async function inspectActiveRuns(
  rows: { userId: string; sessionId: string }[],
  runPipeline: (entries: { userId: string; sessionId: string }[]) => Promise<unknown[] | null> = (
    entries,
  ) =>
    withRedis((client) =>
      entries
        .reduce(
          (pipe, row) => pipe.hmget(activeRunKey(row.userId, row.sessionId), 'streamId'),
          client.pipeline(),
        )
        .exec(),
    ),
  redisOn = config.redis.enabled,
): Promise<LiveState[]> {
  if (!rows.length) return []
  const local = rows.map((row) => conversationTurnInFlight(row.sessionId))

  if (!redisOn) return local.map((busy) => (busy ? 'busy' : 'idle'))
  let guards: unknown[] | null

  try {
    guards = await runPipeline(rows)
  } catch {
    return local.map((busy) => (busy ? 'busy' : 'unavailable'))
  }
  if (!Array.isArray(guards) || guards.length !== rows.length)
    return local.map((busy) => (busy ? 'busy' : 'unavailable'))

  return rows.map((_, i) => (local[i] ? 'busy' : parseActiveRunEntry(guards[i])))
}

/** Strict queue check: distinguishes empty, queued messages and failed Redis reads. */
export async function inspectQueueState(
  userId: string,
  sessionId: string,
  readLength: (key: string) => Promise<number | null> = (key) =>
    tryRedis((client) => client.llen(key)),
  redisOn = config.redis.enabled,
): Promise<LiveState> {
  const key = pendingKey(userId, sessionId)

  if ((localQueues.get(key)?.length ?? 0) > 0) return 'busy'
  if (!redisOn) return 'idle'
  try {
    const length = await readLength(key)

    if (typeof length !== 'number' || !Number.isInteger(length) || length < 0) return 'unavailable'

    return length > 0 ? 'busy' : 'idle'
  } catch {
    return 'unavailable'
  }
}
