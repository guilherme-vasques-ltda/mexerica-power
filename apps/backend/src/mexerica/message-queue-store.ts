// The chat's message queue as Mexerica runs it (MEP-162): a sender reorders
// their own waiting messages. The queue itself stays the one in pending-messages.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { TRANSCRIPT_SOURCES } from '@/lib/agent/pending-message-types'
import { localQueues, pendingKey, tryRedis } from '@/lib/agent/pending-messages'
import { applySlotOrder } from '@/lib/agent/pending-reorder'
import { bumpLocalMoveEpochs, reorderEpochKey } from '@/lib/agent/pending-replace'
import { AppError } from '@/lib/errors'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { abandonReorderedPromotions } from '@/mexerica/computer-wait/promotion-guards'
import { withReorderFence } from '@/mexerica/computer-wait/reorder-fence'
import { computerWaitPinned, crossesComputerWait } from '@/mexerica/computer-wait/rules'

import {
  boundedSnapshot,
  clearReorderOp,
  localWithinBytes,
  REORDER_MAX_BYTES,
  REORDER_MAX_ITEMS,
  resolveRedisReorderReply,
  REWRITE_LUA,
  sha1,
} from './message-queue-snapshot'

import type { RewriteRefusal } from './message-queue-snapshot'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export { REORDER_MAX_BYTES, REORDER_MAX_ITEMS, type RewriteRefusal } from './message-queue-snapshot'

/** Sources a person sends themselves: theirs to reorder. */
export const PERSON_SOURCES = new Set(['app', 'mcp'])
const REWRITE_TRIES = 3

type Entry = { raw: string; message: PendingUserMessage | null }

export type QueueOwner = { userId: string; sessionId: string }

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

async function rewriteLocal<R>(
  queue: QueueOwner,
  key: string,
  rewrite: (entries: Entry[]) => Promise<Rewrite<R>>,
): Promise<{ result: R } | RewriteRefusal> {
  for (let attempt = 0; attempt < REWRITE_TRIES; attempt++) {
    const local = [...(localQueues.get(key) ?? [])]

    if (local.length > REORDER_MAX_ITEMS || !localWithinBytes(local)) return 'too_large'
    const outcome = await rewrite(local.map((message) => ({ raw: '', message })))

    if (!('entries' in outcome)) return { result: outcome.result }
    const movedIds = outcome.movedIds ?? []
    const step = await withReorderFence(queue.userId, queue.sessionId, movedIds, async () => {
      const current = localQueues.get(key) ?? []

      if (current.length !== local.length || current.some((e, i) => e !== local[i]))
        return 'retry' as const
      localQueues.set(
        key,
        outcome.entries.flatMap((e) => (e.message ? [e.message] : [])),
      )
      const bumped = bumpLocalMoveEpochs(queue.userId, queue.sessionId, movedIds)

      if (movedIds.length > 0)
        await abandonReorderedPromotions(queue.userId, queue.sessionId, bumped)

      return { result: outcome.result }
    })

    if (step !== 'retry') return step
  }

  return 'unavailable'
}

async function rewriteQueue<R>(
  queue: QueueOwner,
  rewrite: (entries: Entry[]) => Promise<Rewrite<R>>,
): Promise<{ result: R } | RewriteRefusal> {
  const key = pendingKey(queue.userId, queue.sessionId)

  if (!config.redis.enabled) return await rewriteLocal(queue, key, rewrite)
  for (let attempt = 0; attempt < REWRITE_TRIES; attempt++) {
    const raw = await boundedSnapshot(key)

    if (raw === null || raw === 'too_large') return raw === null ? 'unavailable' : 'too_large'
    const outcome = await rewrite(raw.map((value) => ({ raw: value, message: parse(value) })))

    if (!('entries' in outcome)) return { result: outcome.result }
    const movedIds = outcome.movedIds ?? []
    const step = await withReorderFence(queue.userId, queue.sessionId, movedIds, async () => {
      const nextRaw = outcome.entries.map((entry) => entry.raw)
      const epochKey = reorderEpochKey(queue.userId, queue.sessionId)
      const opId = randomUUID()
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
          opId,
        ),
      )

      if (written === -1) return 'too_large' as const
      const resolution = await resolveRedisReorderReply(
        queue.userId,
        queue.sessionId,
        opId,
        written,
      )

      if (resolution.status === 'ok') {
        if (movedIds.length > 0)
          await abandonReorderedPromotions(queue.userId, queue.sessionId, resolution.epochs)
        await clearReorderOp(queue.userId, queue.sessionId, opId)

        return { result: outcome.result }
      }

      return resolution.status === 'unavailable' ? ('unavailable' as const) : 'retry'
    })

    if (step !== 'retry') return step
  }

  return 'unavailable'
}

const messageStarted = () =>
  new AppError(
    409,
    'queued_message_started',
    'The message that already started keeps its place. You can move the ones after it.',
  )

/** Puts the sender's waiting messages in the order of `ids`: their new order, or why it was refused. */
export async function reorderOwnQueued(
  queue: QueueOwner,
  userId: string,
  ids: string[],
  startedStreamId?: string,
): Promise<{ result: string[] } | RewriteRefusal> {
  const mine = sentBy(queue.userId, userId)
  const started = (message: PendingUserMessage | null) =>
    startedStreamId !== undefined && message?.chat?.streamId === startedStreamId
  const movable = (message: PendingUserMessage | null): message is PendingUserMessage =>
    mine(message) && !started(message)

  return await rewriteQueue(queue, async (entries) => {
    const barrier = await computerWaitBarrier(queue.userId, queue.sessionId)
    const asked = reorderEntries(entries, mine, ids)
    const running = entries.findIndex((entry) => started(entry.message))
    const runningMoves = running >= 0 && asked[running] !== entries[running]

    // A send stays listed while its turn starts. An app that no longer shows it does not name it.
    if (runningMoves && ids.includes(entries[running]?.message?.id ?? '')) throw messageStarted()
    const next = runningMoves ? reorderEntries(entries, movable, ids) : asked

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
