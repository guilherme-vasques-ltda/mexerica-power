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
): Map<string, number> {
  const bumped = new Map<string, number>()

  if (movedIds.length === 0) return bumped
  const key = pendingKey(userId, sessionId)
  const map = localReorderEpochs.get(key) ?? new Map<string, number>()

  for (const id of movedIds) {
    const next = (map.get(id) ?? 0) + 1

    map.set(id, next)
    bumped.set(id, next)
  }
  localReorderEpochs.set(key, map)

  return bumped
}

export function parseMovedEpochs(reply: unknown): Map<string, number> {
  const epochs = new Map<string, number>()

  if (!Array.isArray(reply)) return epochs
  for (let i = 1; i + 1 < reply.length; i += 2) {
    const id = reply[i]
    const epoch = Number(reply[i + 1])

    if (typeof id === 'string' && Number.isFinite(epoch)) epochs.set(id, epoch)
  }

  return epochs
}

export const REQUEUE_HEAD_LUA = `local first = 7
if ARGV[2] ~= '' then first = 8
  if ARGV[6] == '' or (tonumber(redis.call('HGET', KEYS[3], ARGV[2]) or '0') == tonumber(ARGV[6])) then
    for _, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
      local ok, it = pcall(cjson.decode, raw)
      local w = ok and type(it) == 'table' and type(it.computerWait) == 'table' and type(it.computerWait.waitId) == 'string' and it.computerWait.waitId or ''
      local seqOk = ok and type(it) == 'table' and ((ARGV[4] == '' and type(it.queueSequence) == 'nil') or (ARGV[4] ~= '' and type(it.queueSequence) == 'number' and it.queueSequence == tonumber(ARGV[4])))
      local r = ok and type(it) == 'table' and type(it.receivedAt) == 'string' and it.receivedAt or ''
      if ok and type(it) == 'table' and it.id == ARGV[2] and w == ARGV[3] and seqOk and r == ARGV[5] then
        redis.call('LREM', KEYS[1], 1, raw) first = 7 break end end end end
for i = #ARGV, first, -1 do redis.call('LPUSH', KEYS[1], ARGV[i]) end
if #ARGV >= first then redis.call('SADD', KEYS[2], ARGV[1]) end
return 1`

export function matchesLocalWaitingHead(
  key: string,
  head: PendingUserMessage,
  candidate: PendingUserMessage,
  expectedEpoch?: number,
): boolean {
  if (
    expectedEpoch !== undefined &&
    (localReorderEpochs.get(key)?.get(head.id) ?? 0) !== expectedEpoch
  )
    return false

  return (
    candidate.id === head.id &&
    (candidate.computerWait?.waitId ?? '') === (head.computerWait?.waitId ?? '') &&
    candidate.queueSequence === head.queueSequence &&
    (candidate.receivedAt ?? '') === (head.receivedAt ?? '')
  )
}

export function requeueHeadArgs(
  session: string,
  messages: readonly PendingUserMessage[],
  waiting: boolean,
  expectedEpoch?: number,
): string[] {
  const head = waiting ? messages[0] : undefined

  return [
    session,
    head?.id ?? '',
    head?.computerWait?.waitId ?? '',
    typeof head?.queueSequence === 'number' ? String(head.queueSequence) : '',
    head?.receivedAt ?? '',
    waiting && expectedEpoch !== undefined ? String(expectedEpoch) : '',
    ...messages.map((m) => JSON.stringify(m)),
  ]
}

export async function readConfirmedEpochs(
  userId: string,
  sessionId: string,
  movedIds: readonly string[],
): Promise<Map<string, number>> {
  const pairs = await Promise.all(
    movedIds.map(async (id) => [id, await readMoveEpoch(userId, sessionId, id)] as const),
  )

  return new Map(
    pairs.filter((pair): pair is [string, number] => typeof pair[1] === 'number' && pair[1] > 0),
  )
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
    const updated = copy
      ? local.map((e, i) => (i === at ? copy : e))
      : local.filter((_, i) => i !== at)

    localQueues.set(key, updated)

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
    localQueues.set(
      key,
      local.map((e, i) => (i === at ? next : e)),
    )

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
