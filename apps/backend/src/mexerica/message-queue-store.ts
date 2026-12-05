// The chat's message queue as Mexerica runs it (MEP-162): a sender reorders and
// edits their own waiting messages. The queue itself stays the one in pending-messages.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { TRANSCRIPT_SOURCES } from '@/lib/agent/pending-message-types'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { AppError } from '@/lib/errors'
import { withRedis } from '@/lib/redis'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'
import type { Redis } from 'ioredis'

/** Sources a person sends themselves: theirs to reorder. */
export const PERSON_SOURCES = new Set(['app', 'mcp'])
const PENDING_TEXT_CHARS = 4_000

// As long as a queued send may be (MAX_QUEUED_MESSAGE_CHARS, session-queue-turn.ts).
export const MAX_EDITED_TEXT_CHARS = 12_000_000
const REWRITE_TRIES = 5

type Entry = { raw: string; message: PendingUserMessage | null; changed?: boolean }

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

/** The session's queue as stored, or a 503 when it cannot be read: never an empty queue by mistake. */
async function readQueueStrict(queue: QueueOwner): Promise<PendingUserMessage[]> {
  const key = pendingKey(queue.userId, queue.sessionId)
  const local = localQueues.get(key) ?? []

  if (!config.redis.enabled) return [...local]
  const raw = await tryRedis((c) => c.lrange(key, 0, -1))

  if (!Array.isArray(raw))
    throw new AppError(503, 'message_queue_unavailable', 'The queue could not be read. Try again.')

  return [...local, ...raw.map(parse).filter((message) => message !== null)]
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

/** The text a waiting app message runs with: its text parts, as the queue renders them. */
export function chatText(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
    .join('\n\n')
}

/** The message with `text` in place of its text parts, where the first one was; other parts stay. */
export function withText(message: UIMessage, text: string): UIMessage {
  const first = message.parts.findIndex((part) => part.type === 'text')
  const at = first < 0 ? 0 : first
  const others = message.parts.filter((part) => part.type !== 'text')
  const before = message.parts.slice(0, at).filter((part) => part.type !== 'text').length
  const replaced = text ? [{ type: 'text' as const, text }] : []

  return { ...message, parts: [...others.slice(0, before), ...replaced, ...others.slice(before)] }
}

export type EditRefusal = 'not_found' | 'not_sender' | 'changed' | 'empty' | 'too_long'
export type EditResult = { ok: true; id: string; text: string } | { ok: false; reason: EditRefusal }

/** Whether `userId` sent this app message and so may read and edit its text. */
const editableBy = (message: PendingUserMessage, owner: string, userId: string) =>
  Boolean(message.chat) && message.source === 'app' && (message.actorUserId ?? owner) === userId

/**
 * The waiting app message edited. It waits under a new id, its version: a
 * starter that already copied the old one finds it gone when its agent starts
 * and stops that turn, as when a sender takes a message back, so the edited
 * one runs next instead. `expectedText`, when given, must still be its text.
 */
export function editEntry(
  message: PendingUserMessage,
  owner: string,
  userId: string,
  text: string,
  expectedText?: string,
  newId: string = randomUUID(),
): { ok: true; message: PendingUserMessage; text: string } | { ok: false; reason: EditRefusal } {
  if (!message.chat || !editableBy(message, owner, userId))
    return { ok: false, reason: 'not_sender' }
  if (expectedText !== undefined && chatText(message.chat.message) !== expectedText)
    return { ok: false, reason: 'changed' }
  const edited = { ...withText(message.chat.message, text.trim() ? text : ''), id: newId }

  if (edited.parts.length === 0) return { ok: false, reason: 'empty' }
  if (JSON.stringify(edited).length > MAX_EDITED_TEXT_CHARS)
    return { ok: false, reason: 'too_long' }

  return {
    ok: true,
    text: chatText(edited),
    message: {
      ...message,
      id: newId,
      renderedText: chatText(edited).slice(0, PENDING_TEXT_CHARS),
      // A fresh stream too: the turn a starter stopped for the old copy keeps its own.
      chat: { ...message.chat, streamId: randomUUID(), message: edited },
    },
  }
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
    const next = outcome.entries.map((entry) =>
      entry.changed && entry.message ? JSON.stringify(entry.message) : entry.raw,
    )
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

/** Edits the text of the sender's own waiting app message. Null when the queue is unavailable. */
export async function editOwnQueued(
  queue: QueueOwner,
  userId: string,
  messageId: string,
  text: string,
  expectedText?: string,
): Promise<EditResult | null> {
  const newId = randomUUID()

  return await rewriteQueue<EditResult>(queue, (entries) => {
    const index = entries.findIndex(
      (entry) => entry.message?.id === messageId && inTranscript(entry.message),
    )
    const found = entries[index]?.message

    if (!found) return { result: { ok: false, reason: 'not_found' } }
    const edited = editEntry(found, queue.userId, userId, text, expectedText, newId)

    if (!edited.ok) return { result: edited }
    const next = [...entries]

    next[index] = { raw: '', message: edited.message, changed: true }

    return { entries: next, result: { ok: true, id: newId, text: edited.text } }
  })
}

/** The full text of the sender's own waiting app message, which the queue lists only in part. */
export async function readOwnQueued(
  queue: QueueOwner,
  userId: string,
  messageId: string,
): Promise<EditResult> {
  const found = (await readQueueStrict(queue)).find(
    (message) => message.id === messageId && inTranscript(message),
  )

  if (!found) return { ok: false, reason: 'not_found' }
  if (!found.chat || !editableBy(found, queue.userId, userId))
    return { ok: false, reason: 'not_sender' }

  return { ok: true, id: found.id, text: chatText(found.chat.message) }
}
