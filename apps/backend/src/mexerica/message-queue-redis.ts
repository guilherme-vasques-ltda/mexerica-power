// The Redis side of Mexerica's message queue (MEP-162): reads that tell a
// failure from an empty answer, and the mark of the message being launched.
import { config } from '@/config'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { AppError } from '@/lib/errors'
import { withRedis } from '@/lib/redis'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Redis } from 'ioredis'

export type QueueOwner = { userId: string; sessionId: string }

export async function tryRedis<T>(op: (client: Redis) => Promise<T>): Promise<T | null> {
  try {
    return await withRedis(op)
  } catch {
    return null
  }
}

/** A Redis call whose failure must not pass for an empty answer: it throws a 503 instead. */
export async function mustRedis<T>(op: (client: Redis) => Promise<T>): Promise<T> {
  const result = await withRedis(async (client) => ({ value: await op(client) })).catch(() => null)

  if (!result) throw storeUnavailable()

  return result.value
}

export const storeUnavailable = () =>
  new AppError(503, 'message_queue_unavailable', 'The queue could not be read. Try again.')

/** The message the queue starter is handing to the agent: it runs as it was then. */
export const launchKey = (queue: QueueOwner) =>
  `mexerica:queue-launching:${queue.userId}:${queue.sessionId}`
const localLaunches = new Map<string, string>()

/** The launch mark without Redis, in this process. */
export const localLaunch = {
  get: (key: string) => localLaunches.get(key) ?? null,
  set: (key: string, id: string) => {
    localLaunches.set(key, id)
  },
  delete: (key: string) => localLaunches.delete(key),
}

/** The session's queue as stored, or a 503 when it cannot be read: never an empty queue by mistake. */
export async function readQueueStrict(queue: QueueOwner): Promise<PendingUserMessage[]> {
  const key = pendingKey(queue.userId, queue.sessionId)
  const local = localQueues.get(key) ?? []

  if (!config.redis.enabled) return [...local]
  const raw = await mustRedis((c) => c.lrange(key, 0, -1))

  return [...local, ...raw.map(parse).filter((message) => message !== null)]
}

export function parse(raw: string): PendingUserMessage | null {
  try {
    const parsed = JSON.parse(raw) as PendingUserMessage

    return typeof parsed?.renderedText === 'string' ? parsed : null
  } catch {
    return null
  }
}
