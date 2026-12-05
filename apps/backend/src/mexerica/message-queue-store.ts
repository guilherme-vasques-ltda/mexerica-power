// The chat's message queue as Mexerica runs it (MEP-162): a sender reorders
// their own waiting messages. The queue itself stays the one in pending-messages.
import { config } from '@/config'
import { TRANSCRIPT_SOURCES } from '@/lib/agent/pending-message-types'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { withRedis } from '@/lib/redis'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Redis } from 'ioredis'

/** Sources a person sends themselves: theirs to reorder. */
export const PERSON_SOURCES = new Set(['app', 'mcp'])
const REWRITE_TRIES = 5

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

type Rewrite<R> = { entries: Entry[]; result: R } | { result: R }

/**
 * Rewrites a session's queue in one step. On Redis the new list is written only
 * while the queue is still the one read, so a message that started or arrived in
 * between is never lost or run twice; the rewrite is then tried again on the new list.
 */
async function rewriteQueue<R>(
  queue: QueueOwner,
  rewrite: (entries: Entry[]) => Rewrite<R>,
): Promise<R | null> {
  const key = pendingKey(queue.userId, queue.sessionId)

  if (!config.redis.enabled) {
    const local = localQueues.get(key) ?? []
    const outcome = rewrite(local.map((message) => ({ raw: '', message })))

    if ('entries' in outcome)
      localQueues.set(
        key,
        outcome.entries.flatMap((entry) => (entry.message ? [entry.message] : [])),
      )

    return outcome.result
  }
  for (let attempt = 0; attempt < REWRITE_TRIES; attempt++) {
    const raw = await tryRedis((c) => c.lrange(key, 0, -1))

    if (!Array.isArray(raw)) return null
    const outcome = rewrite(raw.map((value) => ({ raw: value, message: parse(value) })))

    if (!('entries' in outcome)) return outcome.result
    const next = outcome.entries.map((entry) => entry.raw)
    const written = await tryRedis((c) =>
      c.eval(
        `
          local current = redis.call('LRANGE', KEYS[1], 0, -1)
          local count = tonumber(ARGV[1])
          if #current ~= count then return 0 end
          for i = 1, count do
            if current[i] ~= ARGV[i + 1] then return 0 end
          end
          redis.call('DEL', KEYS[1])
          for i = count + 2, #ARGV do
            redis.call('RPUSH', KEYS[1], ARGV[i])
          end
          return 1
        `,
        1,
        key,
        String(raw.length),
        ...raw,
        ...next,
      ),
    )

    if (written === 1) return outcome.result
    if (written === null) return null
  }

  return null
}

/** Puts the sender's waiting messages in the order of `ids`. Their new order, or null when unavailable. */
export async function reorderOwnQueued(
  queue: QueueOwner,
  userId: string,
  ids: string[],
): Promise<string[] | null> {
  const mine = sentBy(queue.userId, userId)

  return await rewriteQueue(queue, (entries) => {
    const next = reorderEntries(entries, mine, ids)
    const order = next.flatMap((entry) => (mine(entry.message) ? [entry.message.id] : []))

    return next.every((entry, index) => entry === entries[index])
      ? { result: order }
      : { entries: next, result: order }
  })
}
