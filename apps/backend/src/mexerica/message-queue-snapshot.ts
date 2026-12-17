// Redis snapshot and atomic rewrite helpers for Mexerica's queue store (MEP-162).
import { createHash } from 'node:crypto'

import { config } from '@/config'
import { localQueues, pendingKey, tryRedis } from '@/lib/agent/pending-messages'
import { localReorderEpochs, parseMovedEpochs, reorderEpochKey } from '@/lib/agent/pending-replace'
import { withRedis } from '@/lib/redis'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** A queue past these is not reordered: it is refused untouched before it is read. */
export const REORDER_MAX_ITEMS = 200
export const REORDER_MAX_BYTES = 4 * 1024 * 1024

/** Why a rewrite did not happen: the queue could not be read, or it is over the budget. */
export type RewriteRefusal = 'unavailable' | 'too_large'

// Matches Redis's redis.sha1hex to compare entries without sending them; not a security use.
// eslint-disable-next-line sonarjs/hashing
export const sha1 = (raw: string) => createHash('sha1').update(raw, 'utf8').digest('hex')

/** Reads the queue inside Redis under size/item caps without leaking oversized payloads. */
export async function boundedSnapshot(key: string): Promise<string[] | 'too_large' | null> {
  try {
    const read = await withRedis((c) =>
      c.eval(
        `
          local count = redis.call('LLEN', KEYS[1])
          if count > tonumber(ARGV[1]) then return {0} end
          local list = {1}
          local bytes = 0
          for i = 0, count - 1 do
            local entry = redis.call('LINDEX', KEYS[1], i)
            bytes = bytes + #entry
            if bytes > tonumber(ARGV[2]) then return {0} end
            list[#list + 1] = entry
          end
          return list
        `,
        1,
        key,
        String(REORDER_MAX_ITEMS),
        String(REORDER_MAX_BYTES),
      ),
    )

    if (!Array.isArray(read)) return null
    const [status, ...raw] = read as unknown[]

    if (status === 0) return 'too_large'

    return status === 1 && raw.every((value) => typeof value === 'string')
      ? (raw as string[])
      : null
  } catch {
    return null
  }
}

/** Whether a local queue is within the byte budget, counted as Redis would store it. */
export function localWithinBytes(messages: PendingUserMessage[]) {
  let total = 0

  for (const message of messages) {
    total += Buffer.byteLength(JSON.stringify(message))
    if (total > REORDER_MAX_BYTES) return false
  }

  return true
}

export const REWRITE_LUA = `local count, bytes, nextBytes, max, opId = tonumber(ARGV[1]), 0, 0, tonumber(ARGV[#ARGV - 1]), ARGV[#ARGV]
if opId ~= '' then local prev = redis.call('HGET', KEYS[2], 'op:' .. opId) if prev then return cjson.decode(prev) end end
if redis.call('LLEN', KEYS[1]) ~= count then return 0 end
for i = 1, count do
  local entry = redis.call('LINDEX', KEYS[1], i - 1)
  bytes = bytes + #entry
  if bytes > max or redis.sha1hex(entry) ~= ARGV[i + 2] then return bytes > max and -1 or 0 end
end
for i = count + 3, #ARGV - 2 do
  nextBytes = nextBytes + #ARGV[i]
  if nextBytes > max then return -1 end
end
redis.call('DEL', KEYS[1])
for i = count + 3, #ARGV - 2 do redis.call('RPUSH', KEYS[1], ARGV[i]) end
local moved, out = cjson.decode(ARGV[2]), {1}
if #moved > 0 then
  for _, id in ipairs(moved) do out[#out + 1] = id out[#out + 1] = redis.call('HINCRBY', KEYS[2], id, 1) end
end
if opId ~= '' then redis.call('HSET', KEYS[2], 'op:' .. opId, cjson.encode(out)) end
if #moved > 0 or opId ~= '' then redis.call('EXPIRE', KEYS[2], 86400) end
return out`

async function confirmReorderOp(
  userId: string,
  sessionId: string,
  opId: string,
): Promise<Map<string, number> | 'none' | null> {
  const raw = await tryRedis((c) =>
    c.eval(
      "return redis.call('HGET', KEYS[1], ARGV[1]) or 'NONE'",
      1,
      reorderEpochKey(userId, sessionId),
      `op:${opId}`,
    ),
  )

  if (raw === 'NONE') return 'none'
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as unknown

    return Array.isArray(parsed) && parsed[0] === 1 ? parseMovedEpochs(parsed) : null
  } catch {
    return null
  }
}

export async function clearReorderOp(userId: string, sessionId: string, opId: string) {
  await tryRedis((c) => c.hdel(reorderEpochKey(userId, sessionId), `op:${opId}`))
}

export async function resolveRedisReorderReply(
  userId: string,
  sessionId: string,
  opId: string,
  result: unknown,
): Promise<
  | { status: 'ok'; epochs: Map<string, number> }
  | { status: 'not_applied' }
  | { status: 'unavailable' }
> {
  if (Array.isArray(result) && result[0] === 1) {
    return { status: 'ok', epochs: parseMovedEpochs(result) }
  }
  if (result !== null && result !== 0) return { status: 'not_applied' }
  const confirmed = await confirmReorderOp(userId, sessionId, opId)

  if (confirmed === 'none') return { status: 'not_applied' }
  if (confirmed === null) return { status: 'unavailable' }

  return { status: 'ok', epochs: confirmed }
}

/** Reads queue items and move-epoch hash together in one atomic Redis Lua round trip. */
export async function readRedisQueueWithEpochs(
  key: string,
  epochKey: string,
): Promise<{ raws: unknown[]; epochs: Map<string, number> } | null> {
  const read = await tryRedis((c) =>
    c.eval(
      "return {redis.call('LRANGE', KEYS[1], 0, -1), redis.call('HGETALL', KEYS[2])}",
      2,
      key,
      epochKey,
    ),
  )

  if (!Array.isArray(read) || !Array.isArray(read[0]) || !Array.isArray(read[1])) return null
  const epochs = new Map<string, number>()
  const flat = read[1] as unknown[]

  for (let i = 0; i + 1 < flat.length; i += 2) {
    const id = flat[i]
    const n = Number(flat[i + 1])

    if (
      typeof id === 'string' &&
      !id.startsWith('settled:') &&
      !id.startsWith('op:') &&
      Number.isFinite(n)
    )
      epochs.set(id, n)
  }

  return { raws: read[0] as unknown[], epochs }
}

/** Reads runnable queue items together with their reorder epoch map (atomic under Redis). */
export async function readQueueAndEpochs(
  userId: string,
  sessionId: string,
  parse: (raw: unknown) => PendingUserMessage | null,
): Promise<{ raw: PendingUserMessage[]; epochs: Map<string, number> | null }> {
  const key = pendingKey(userId, sessionId)
  const local = localQueues.get(key) ?? []

  if (!config.redis.enabled) {
    return { raw: [...local], epochs: new Map(localReorderEpochs.get(key) ?? []) }
  }
  const read = await readRedisQueueWithEpochs(key, reorderEpochKey(userId, sessionId))

  return {
    raw: [...local, ...(read?.raws ?? []).map(parse).filter((m) => m !== null)],
    epochs: read?.epochs ?? null,
  }
}

const sameHeadSlot = (head: PendingUserMessage, candidate: PendingUserMessage) =>
  candidate.id === head.id &&
  (candidate.computerWait?.waitId ?? '') === (head.computerWait?.waitId ?? '') &&
  candidate.queueSequence === head.queueSequence &&
  (candidate.receivedAt ?? '') === (head.receivedAt ?? '')

const blocksHeadRequeue = (m: PendingUserMessage) =>
  m.source !== 'agent.thread' || typeof m.queueSequence === 'number' || Boolean(m.computerWait)

/** Replaces a waiting local head in its current slot (or prepends carried items if gone). */
export function requeueLocalAtHead(
  key: string,
  queue: readonly PendingUserMessage[],
  messages: readonly PendingUserMessage[],
  expectedEpoch?: number,
): PendingUserMessage[] {
  const head = messages[0]!
  const epoch = localReorderEpochs.get(key)?.get(head.id) ?? 0

  if (expectedEpoch !== undefined && epoch !== expectedEpoch) return [...queue]
  const at = queue.findIndex((m) => sameHeadSlot(head, m))

  if (at < 0) return [...messages.slice(1), ...queue]
  if (expectedEpoch === undefined && epoch > 0 && at > 0) return [...queue]
  if (at > 0 && (expectedEpoch !== undefined || queue.slice(0, at).some(blocksHeadRequeue))) {
    return [...queue.slice(0, at), ...messages, ...queue.slice(at + 1)]
  }

  return [...messages, ...queue.slice(0, at), ...queue.slice(at + 1)]
}
