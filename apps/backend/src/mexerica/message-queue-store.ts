// The chat's message queue as Mexerica runs it (MEP-162): a sender reorders
// their own waiting messages. The queue itself stays the one in pending-messages.
import { createHash } from 'node:crypto'

import { config } from '@/config'
import { TRANSCRIPT_SOURCES } from '@/lib/agent/pending-message-types'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { applySlotOrder } from '@/lib/agent/pending-reorder'
import { bumpLocalMoveEpochs, reorderEpochKey } from '@/lib/agent/pending-replace'
import { withRedis } from '@/lib/redis'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { abandonReorderedPromotions } from '@/mexerica/computer-wait/promotion-guards'
import { withReorderFence } from '@/mexerica/computer-wait/reorder-fence'
import { computerWaitPinned, crossesComputerWait } from '@/mexerica/computer-wait/rules'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Redis } from 'ioredis'

/** Sources a person sends themselves: theirs to reorder. */
export const PERSON_SOURCES = new Set(['app', 'mcp'])
const REWRITE_TRIES = 3

type Entry = { raw: string; message: PendingUserMessage | null }

export type QueueOwner = { userId: string; sessionId: string }

async function tryRedis<T>(op: (client: Redis) => Promise<T>): Promise<T | null> {
  try {
    return await withRedis(op)
  } catch {
    return null
  }
}

function parse(raw: string): PendingUserMessage | null {
  try {
    const parsed = JSON.parse(raw) as PendingUserMessage

    return typeof parsed?.renderedText === 'string' ? parsed : null
  } catch {
    return null
  }
}

export const inTranscript = (message: PendingUserMessage | null): message is PendingUserMessage =>
  Boolean(message && (TRANSCRIPT_SOURCES as readonly string[]).includes(message.source))

/** A waiting message its sender may reorder: one they sent themselves, through the app or MCP. */
export function sentBy(owner: string, userId: string) {
  return (message: PendingUserMessage | null): message is PendingUserMessage =>
    inTranscript(message) &&
    PERSON_SOURCES.has(message.source) &&
    (message.actorUserId ?? owner) === userId
}

/**
 * The sender's messages take the order `ids` gives, in the places they already
 * hold: no one else's message moves. Ids not listed keep their order after the listed ones.
 */
export function reorderEntries<T extends { message: PendingUserMessage | null }>(
  entries: T[],
  mine: (message: PendingUserMessage | null) => message is PendingUserMessage,
  ids: string[],
): T[] {
  const rank = new Map(ids.map((id, index) => [id, index]))
  const slots = entries.flatMap((entry, index) => (mine(entry.message) ? [index] : []))
  const ordered = slots
    .map((slot, index) => ({
      slot,
      rank: rank.get(entries[slot]?.message?.id ?? '') ?? ids.length + index,
    }))
    .sort((a, b) => a.rank - b.rank)
  const next = [...entries]

  slots.forEach((slot, index) => {
    const entry = entries[ordered[index]?.slot ?? slot]

    if (entry) next[slot] = entry
  })

  return next
}

type Rewrite<R> = { entries: Entry[]; movedIds?: string[]; result: R } | { result: R }

/** A queue past these is not reordered: it is refused untouched before it is read. */
export const REORDER_MAX_ITEMS = 200
export const REORDER_MAX_BYTES = 4 * 1024 * 1024

/** Why a rewrite did not happen: the queue could not be read, or it is over the budget. */
export type RewriteRefusal = 'unavailable' | 'too_large'

// Matches Redis's redis.sha1hex to compare entries without sending them; not a security use.
// eslint-disable-next-line sonarjs/hashing
const sha1 = (raw: string) => createHash('sha1').update(raw, 'utf8').digest('hex')

/**
 * The queue read in one step inside Redis, entry by entry, summing each entry's
 * real length (so list compression does not hide it): a queue over the budget is
 * refused as soon as it passes, before any entry leaves Redis. Null when Redis
 * cannot answer.
 */
async function boundedSnapshot(key: string): Promise<string[] | 'too_large' | null> {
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
function localWithinBytes(messages: PendingUserMessage[]) {
  let total = 0

  for (const message of messages) {
    total += Buffer.byteLength(JSON.stringify(message))
    if (total > REORDER_MAX_BYTES) return false
  }

  return true
}

/**
 * Rewrites a session's queue in one step. On Redis the list is checked against
 * the budget while it is read, and the new order is written only while the
 * queue is still the one read (compared by hash, so only the order travels):
 * a message that started or arrived in between is never lost or run twice. A
 * write whose answer was lost is confirmed by reading the queue again.
 */
const REWRITE_LUA = `local count = tonumber(ARGV[1])
if redis.call('LLEN', KEYS[1]) ~= count then return 0 end
local bytes, nextBytes = 0, 0
for i = 1, count do
  local entry = redis.call('LINDEX', KEYS[1], i - 1)
  bytes = bytes + #entry
  if bytes > tonumber(ARGV[#ARGV]) or redis.sha1hex(entry) ~= ARGV[i + 2] then return bytes > tonumber(ARGV[#ARGV]) and -1 or 0 end
end
for i = count + 3, #ARGV - 1 do
  nextBytes = nextBytes + #ARGV[i]
  if nextBytes > tonumber(ARGV[#ARGV]) then return -1 end
end
redis.call('DEL', KEYS[1])
for i = count + 3, #ARGV - 1 do redis.call('RPUSH', KEYS[1], ARGV[i]) end
local moved = cjson.decode(ARGV[2])
if #moved > 0 then for _, id in ipairs(moved) do redis.call('HINCRBY', KEYS[2], id, 1) end redis.call('EXPIRE', KEYS[2], 86400) end
return 1`

async function rewriteQueue<R>(
  queue: QueueOwner,
  rewrite: (entries: Entry[]) => Rewrite<R>,
): Promise<{ result: R } | RewriteRefusal> {
  const key = pendingKey(queue.userId, queue.sessionId)

  if (!config.redis.enabled) {
    const local = localQueues.get(key) ?? []

    if (local.length > REORDER_MAX_ITEMS || !localWithinBytes(local)) return 'too_large'
    const outcome = rewrite(local.map((message) => ({ raw: '', message })))

    if ('entries' in outcome) {
      const movedIds = outcome.movedIds ?? []

      await withReorderFence(queue.userId, queue.sessionId, movedIds, async () => {
        localQueues.set(
          key,
          outcome.entries.flatMap((e) => (e.message ? [e.message] : [])),
        )
        bumpLocalMoveEpochs(queue.userId, queue.sessionId, movedIds)
        if (movedIds.length > 0)
          await abandonReorderedPromotions(queue.userId, queue.sessionId, movedIds)
      })
    }

    return { result: outcome.result }
  }
  for (let attempt = 0; attempt < REWRITE_TRIES; attempt++) {
    const raw = await boundedSnapshot(key)

    if (raw === null || raw === 'too_large') return raw === null ? 'unavailable' : 'too_large'
    const outcome = rewrite(raw.map((value) => ({ raw: value, message: parse(value) })))

    if (!('entries' in outcome)) return { result: outcome.result }
    const movedIds = outcome.movedIds ?? []
    const step = await withReorderFence(queue.userId, queue.sessionId, movedIds, async () => {
      const nextRaw = outcome.entries.map((entry) => entry.raw)
      const epochKey = reorderEpochKey(queue.userId, queue.sessionId)
      const written = await tryRedis((c) =>
        c.eval(
          REWRITE_LUA,
          2,
          key,
          epochKey,
          String(raw.length),
          JSON.stringify(movedIds),
          ...raw.map(sha1),
          ...nextRaw,
          String(REORDER_MAX_BYTES),
        ),
      )

      if (written === -1) return 'too_large' as const
      const after = written === null ? await boundedSnapshot(key) : null
      const confirmed =
        written === 1 ||
        (Array.isArray(after) &&
          after.length === nextRaw.length &&
          after.every((v, i) => v === nextRaw[i]))

      if (confirmed) {
        if (movedIds.length > 0)
          await abandonReorderedPromotions(queue.userId, queue.sessionId, movedIds)

        return { result: outcome.result }
      }

      return written === null ? ('unavailable' as const) : 'retry'
    })

    if (step !== 'retry') return step
  }

  return 'unavailable'
}

/** Puts the sender's waiting messages in the order of `ids`: their new order, or why it was refused. */
export async function reorderOwnQueued(
  queue: QueueOwner,
  userId: string,
  ids: string[],
): Promise<{ result: string[] } | RewriteRefusal> {
  const mine = sentBy(queue.userId, userId)
  const barrier = await computerWaitBarrier(queue.userId, queue.sessionId)

  return await rewriteQueue(queue, (entries) => {
    const next = reorderEntries(entries, mine, ids)

    // Mexerica (MEP-796): a held send keeps its place, and nothing moves past it.
    const moved = next.flatMap((entry, index) => (entry === entries[index] ? [] : [index]))

    if (
      (barrier && !entries.some((entry) => entry.message?.computerWait?.waitId === barrier._id)) ||
      crossesComputerWait(
        entries.map((entry) => entry.message),
        moved,
      )
    )
      throw computerWaitPinned()
    const order = next.flatMap((entry) => (mine(entry.message) ? [entry.message.id] : []))

    if (moved.length === 0) return { result: order }
    const movedIds = moved.flatMap((index) =>
      next[index]?.message ? [next[index].message.id] : [],
    )
    // Numbers (or legacy arrival times) describe the slots: an entry moved into a slot takes its order key.
    const sequenced = next.map((entry, slot) => {
      if (entry === entries[slot] || !entry.message) return entry
      const updated = applySlotOrder(entry.message, entries[slot]?.message ?? undefined)

      return { raw: JSON.stringify(updated), message: updated }
    })

    return { entries: sequenced, movedIds, result: order }
  })
}
