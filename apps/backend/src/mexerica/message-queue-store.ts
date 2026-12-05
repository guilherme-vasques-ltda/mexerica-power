// The chat's message queue as Mexerica runs it (MEP-162): a sender reorders and
// edits their own waiting messages. The queue itself stays the one in pending-messages.
import { config } from '@/config'
import { TRANSCRIPT_SOURCES } from '@/lib/agent/pending-message-types'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'

import { launchKey, localLaunch, parse, readQueueStrict, tryRedis } from './message-queue-redis'

import type { QueueOwner } from './message-queue-redis'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

/** Sources a person sends themselves: theirs to reorder, and what resumes a paused queue. */
export const PERSON_SOURCES = new Set(['app', 'mcp'])
const PENDING_TEXT_CHARS = 4_000

// As long as a queued send may be (MAX_QUEUED_MESSAGE_CHARS, session-queue-turn.ts).
export const MAX_EDITED_TEXT_CHARS = 12_000_000
const REWRITE_TRIES = 5

type Entry = { raw: string; message: PendingUserMessage | null; changed?: boolean }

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

export type EditRefusal = 'not_found' | 'not_sender' | 'changed' | 'empty' | 'started' | 'too_long'
export type EditResult = { ok: true; text: string } | { ok: false; reason: EditRefusal }

/** Whether `userId` sent this app message and so may read and edit its text. */
const editableBy = (message: PendingUserMessage, owner: string, userId: string) =>
  Boolean(message.chat) && message.source === 'app' && (message.actorUserId ?? owner) === userId

/** The waiting app message edited, when it is still the text its sender saw. */
export function editEntry(
  message: PendingUserMessage,
  owner: string,
  userId: string,
  text: string,
  expectedText: string,
): { ok: true; message: PendingUserMessage; text: string } | { ok: false; reason: EditRefusal } {
  if (!message.chat || !editableBy(message, owner, userId))
    return { ok: false, reason: 'not_sender' }
  if (chatText(message.chat.message) !== expectedText) return { ok: false, reason: 'changed' }
  const edited = withText(message.chat.message, text.trim() ? text : '')

  if (edited.parts.length === 0) return { ok: false, reason: 'empty' }
  if (JSON.stringify(edited).length > MAX_EDITED_TEXT_CHARS)
    return { ok: false, reason: 'too_long' }

  return {
    ok: true,
    text: chatText(edited),
    message: {
      ...message,
      renderedText: chatText(edited).slice(0, PENDING_TEXT_CHARS),
      chat: { ...message.chat, message: edited },
    },
  }
}

type Rewrite<R> = { entries: Entry[]; result: R } | { result: R }

/**
 * Rewrites a session's queue in one step. On Redis the new list is written only
 * while the queue, and the message being handed to the agent, are still the ones
 * read, so a message that started or arrived in between is never lost, run
 * twice or run as it was before an edit; the rewrite is then tried again.
 */
async function rewriteQueue<R>(
  queue: QueueOwner,
  rewrite: (entries: Entry[], launching: string | null) => Rewrite<R>,
): Promise<R | null> {
  const key = pendingKey(queue.userId, queue.sessionId)
  const launch = launchKey(queue)

  if (!config.redis.enabled) {
    const local = localQueues.get(key) ?? []
    const outcome = rewrite(
      local.map((message) => ({ raw: '', message })),
      localLaunch.get(launch),
    )

    if ('entries' in outcome)
      localQueues.set(
        key,
        outcome.entries.flatMap((entry) => (entry.message ? [entry.message] : [])),
      )

    return outcome.result
  }
  for (let attempt = 0; attempt < REWRITE_TRIES; attempt++) {
    const read = await tryRedis(
      (c) =>
        c.eval(
          `return { redis.call('LRANGE', KEYS[1], 0, -1), redis.call('GET', KEYS[2]) or '' }`,
          2,
          key,
          launch,
        ) as Promise<[string[], string]>,
    )

    if (!Array.isArray(read) || !Array.isArray(read[0])) return null
    const [raw, launching] = read
    const outcome = rewrite(
      raw.map((value) => ({ raw: value, message: parse(value) })),
      launching || null,
    )

    if (!('entries' in outcome)) return outcome.result
    const next = outcome.entries.map((entry) =>
      entry.changed && entry.message ? JSON.stringify(entry.message) : entry.raw,
    )
    const written = await tryRedis((c) =>
      c.eval(
        `
          if (redis.call('GET', KEYS[2]) or '') ~= ARGV[1] then return 0 end
          local current = redis.call('LRANGE', KEYS[1], 0, -1)
          local count = tonumber(ARGV[2])
          if #current ~= count then return 0 end
          for i = 1, count do
            if current[i] ~= ARGV[i + 2] then return 0 end
          end
          redis.call('DEL', KEYS[1])
          for i = count + 3, #ARGV do
            redis.call('RPUSH', KEYS[1], ARGV[i])
          end
          return 1
        `,
        2,
        key,
        launch,
        launching,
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

  return await rewriteQueue(queue, (entries, launching) => {
    // The message being handed to the agent runs now, wherever it is put: it keeps its place.
    const movable = (message: PendingUserMessage | null): message is PendingUserMessage =>
      mine(message) && message.id !== launching
    const next = reorderEntries(entries, movable, ids)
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
  expectedText: string,
): Promise<EditResult | null> {
  return await rewriteQueue<EditResult>(queue, (entries, launching) => {
    const index = entries.findIndex(
      (entry) => entry.message?.id === messageId && inTranscript(entry.message),
    )
    const found = entries[index]?.message

    if (!found) return { result: { ok: false, reason: 'not_found' } }
    if (found.id === launching) return { result: { ok: false, reason: 'started' } }
    const edited = editEntry(found, queue.userId, userId, text, expectedText)

    if (!edited.ok) return { result: edited }
    const next = [...entries]

    next[index] = { raw: '', message: edited.message, changed: true }

    return { entries: next, result: { ok: true, text: edited.text } }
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

  return { ok: true, text: chatText(found.chat.message) }
}

export type { QueueOwner } from './message-queue-redis'
export { tryRedis } from './message-queue-redis'
