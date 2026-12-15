// Mexerica (MEP-796): replacing one waiting entry in place, only if it is still exactly as read.
import { config } from '@/config'

import { localQueues, pendingKey, tryRedis } from './pending-messages'

import type { PendingUserMessage } from './pending-message-types'

/**
 * Replaces exactly this stored entry where it waits (MEP-796 promotion). False when it changed,
 * left or was never there: whoever changed it first wins, and the caller must not assume
 * its replacement is queued.
 */
export async function replacePendingEntry(
  userId: string,
  sessionId: string,
  expected: PendingUserMessage,
  next: PendingUserMessage,
): Promise<boolean> {
  const key = pendingKey(userId, sessionId)
  const value = JSON.stringify(expected)
  const local = localQueues.get(key)
  const at = local?.findIndex((entry) => JSON.stringify(entry) === value) ?? -1

  if (local && at >= 0) {
    local[at] = next

    return true
  }
  if (!config.redis.enabled) return false

  return (
    (await tryRedis((c) =>
      c.eval(
        `
          for i, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
            if raw == ARGV[1] then
              redis.call('LSET', KEYS[1], i - 1, ARGV[2])
              return 1
            end
          end
          return 0
        `,
        1,
        key,
        value,
        JSON.stringify(next),
      ),
    )) === 1
  )
}
