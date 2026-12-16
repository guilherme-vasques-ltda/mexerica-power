// Mexerica (MEP-796): replacing one waiting entry in place, only if it is still exactly as read.
import { config } from '@/config'

import { localQueues, pendingKey, tryRedis } from './pending-messages'

import type { PendingUserMessage } from './pending-message-types'

export const reorderEpochKey = (userId: string, sessionId: string) =>
  `${pendingKey(userId, sessionId)}:reorder-epoch`

export const localReorderEpochs = new Map<string, Map<string, number>>()

export function bumpLocalMoveEpochs(
  userId: string,
  sessionId: string,
  movedIds: readonly string[],
) {
  if (movedIds.length === 0) return
  const key = pendingKey(userId, sessionId)
  const map = localReorderEpochs.get(key) ?? new Map<string, number>()

  for (const id of movedIds) map.set(id, (map.get(id) ?? 0) + 1)
  localReorderEpochs.set(key, map)
}

export async function readMoveEpoch(
  userId: string,
  sessionId: string,
  messageId: string,
): Promise<number | null> {
  const key = pendingKey(userId, sessionId)

  if (!config.redis.enabled) return localReorderEpochs.get(key)?.get(messageId) ?? 0
  const n = await tryRedis((c) =>
    c.eval(
      "return tonumber(redis.call('HGET', KEYS[1], ARGV[1]) or '0')",
      1,
      reorderEpochKey(userId, sessionId),
      messageId,
    ),
  )

  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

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
  expectedEpoch?: { messageId: string; epoch: number },
): Promise<boolean> {
  const key = pendingKey(userId, sessionId)
  const value = JSON.stringify(expected)
  const local = localQueues.get(key)
  const at = local?.findIndex((entry) => JSON.stringify(entry) === value) ?? -1

  if (local && at >= 0) {
    if (
      expectedEpoch &&
      (localReorderEpochs.get(key)?.get(expectedEpoch.messageId) ?? 0) !== expectedEpoch.epoch
    ) {
      return false
    }
    local[at] = next

    return true
  }
  if (!config.redis.enabled) return false

  return (
    (await tryRedis((c) =>
      c.eval(
        `
          if ARGV[3] ~= '' then
            if (tonumber(redis.call('HGET', KEYS[2], ARGV[3])) or 0) ~= tonumber(ARGV[4]) then
              return 0
            end
          end
          for i, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
            if raw == ARGV[1] then
              redis.call('LSET', KEYS[1], i - 1, ARGV[2])
              return 1
            end
          end
          return 0
        `,
        2,
        key,
        reorderEpochKey(userId, sessionId),
        value,
        JSON.stringify(next),
        expectedEpoch?.messageId ?? '',
        String(expectedEpoch?.epoch ?? 0),
      ),
    )) === 1
  )
}
