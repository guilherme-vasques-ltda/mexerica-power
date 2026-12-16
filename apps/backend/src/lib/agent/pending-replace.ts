// Mexerica (MEP-796): replacing one waiting entry in place, only if it is still exactly as read.
import { config } from '@/config'

import { localQueues, pendingKey, tryRedis } from './pending-messages'

import type { PendingUserMessage } from './pending-message-types'

export const reorderEpochKey = (userId: string, sessionId: string) =>
  `${pendingKey(userId, sessionId)}:reorder-epoch`

export const localReorderEpochs = new Map<string, Map<string, number>>()
export const localSettledWaits = new Set<string>()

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

/** Verifies this wait's stamp is in Redis and marks it settled so late rollback timeouts abort. */
export async function ackAndVerifyStamp(
  userId: string,
  sessionId: string,
  messageId: string,
  waitId: string,
): Promise<boolean> {
  const key = pendingKey(userId, sessionId)

  if (!config.redis.enabled) {
    const present = Boolean(
      localQueues.get(key)?.some((e) => e.id === messageId && e.computerWait?.waitId === waitId),
    )

    if (present) localSettledWaits.add(waitId)

    return present
  }

  return (
    (await tryRedis((c) =>
      c.eval(
        `
          for _, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
            local ok, item = pcall(cjson.decode, raw)
            if ok and type(item) == 'table' and item.id == ARGV[1] and type(item.computerWait) == 'table' and item.computerWait.waitId == ARGV[2] then
              redis.call('HSET', KEYS[2], 'settled:' .. ARGV[2], '1')
              redis.call('EXPIRE', KEYS[2], 86400)
              return 1
            end
          end
          return 0
        `,
        2,
        key,
        reorderEpochKey(userId, sessionId),
        messageId,
        waitId,
      ),
    )) === 1
  )
}

/** Reverts or removes a rollback stamp in Redis unless settlement already acknowledged it. */
export async function revertRollbackStamp(
  userId: string,
  sessionId: string,
  waitId: string,
  ref: PendingUserMessage,
  copy?: PendingUserMessage,
): Promise<boolean> {
  const key = pendingKey(userId, sessionId)
  const expected = JSON.stringify(ref)

  if (!config.redis.enabled) {
    if (localSettledWaits.has(waitId)) return false
    const local = localQueues.get(key)
    const at = local?.findIndex((entry) => JSON.stringify(entry) === expected) ?? -1

    if (!local || at < 0) return false
    if (copy) local[at] = copy
    else local.splice(at, 1)

    return true
  }

  return (
    (await tryRedis((c) =>
      c.eval(
        `
          if redis.call('HGET', KEYS[2], 'settled:' .. ARGV[1]) == '1' then
            return -1
          end
          for i, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
            if raw == ARGV[2] then
              if ARGV[3] ~= '' then
                redis.call('LSET', KEYS[1], i - 1, ARGV[3])
              else
                redis.call('LREM', KEYS[1], 1, raw)
              end
              return 1
            end
          end
          return 0
        `,
        2,
        key,
        reorderEpochKey(userId, sessionId),
        waitId,
        expected,
        copy ? JSON.stringify(copy) : '',
      ),
    )) === 1
  )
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
