// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hook */
// Messages sent while a session turn is running. Redis makes the queue visible
// to the replica owning the run; the local map serves single-process setups.
import { AppError } from '@/lib/errors'
import { randomUUID } from 'node:crypto'

import type { MessageMetadata } from './message-metadata'
import type { Redis } from 'ioredis'

import { config } from '@/config'
import { logEvent } from '@/lib/observability'
import { withRedis } from '@/lib/redis'
import { claimsKey } from '@/mexerica/queue-delivery/claims'
import { askRedis, settle } from '@/mexerica/queue-delivery/settle'
import { takeStored } from '@/mexerica/queue-delivery/take'

import { parkedFor, wakeUpKey } from './pending-message-types'

export { renderInjectedUserMessages } from './pending-message-render'

export { TRANSCRIPT_SOURCES, speaksInOf } from './pending-message-types'
export type { PendingUserMessage } from './pending-message-types'
import type { PendingUserMessage } from './pending-message-types'

// A queue has no size cap and no expiry: an accepted message waits until it runs,
// or until its sender is told why it will not.
export const PENDING_TEXT_CHARS = 4_000

export function pendingKey(userId: string, sessionId: string): string {
  return `atlas:agentrun-pending:${userId}:${sessionId}`
}

// The sessions a queue was stored for, so finding queues never walks the keyspace.
export const QUEUED_SESSIONS_KEY = 'atlas:agentrun-pending-sessions'

// Never fall back here on Redis errors: another replica may own the run.
export const localQueues = new Map<string, PendingUserMessage[]>()

function takeLocal(key: string): PendingUserMessage[] {
  const queue = localQueues.get(key) ?? []

  localQueues.delete(key)

  return queue
}

// withRedis already swallows operation failures, but a client that is missing
// or misbehaving throws before it gets that far. Losing the user's message —
// or failing the bridge handler carrying it — is the one outcome this module
// exists to prevent, so every Redis attempt degrades to null instead.
export async function tryRedis<T>(op: (client: Redis) => Promise<T>): Promise<T | null> {
  try {
    return await withRedis(op)
  } catch {
    return null
  }
}

/** A session's entry in QUEUED_SESSIONS_KEY, written with its queue. */
export function queuedSession(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`
}

export function buildPendingUserMessage(args: {
  renderedText: string
  source: string
  actorUserId?: string
  metadata?: MessageMetadata
}): PendingUserMessage {
  return {
    id: randomUUID(),
    renderedText: args.renderedText.slice(0, PENDING_TEXT_CHARS),
    source: args.source,
    ...(args.metadata ? { metadata: args.metadata } : {}),
    ...(args.actorUserId ? { actorUserId: args.actorUserId } : {}),
    receivedAt: new Date().toISOString(),
  }
}

/**
 * Whether `entry` was admitted after `message`, which then goes before it. A message with a
 * durable sequence (MEP-796) goes before the first entry with a higher one; entries without
 * one predate sequencing. A held send from before sequences falls back to its arrival time.
 */
function queuedAfter(entry: PendingUserMessage, message: PendingUserMessage): boolean {
  if (typeof message.queueSequence === 'number' && typeof entry.queueSequence === 'number')
    return entry.queueSequence > message.queueSequence

  return Boolean(message.computerWait) && entry.receivedAt > message.receivedAt
}

// How long Redis remembers an enqueue, so that asking for it again stores nothing twice.
const ENQUEUE_OP_SECONDS = 600
const WITHDRAW = `
  redis.call('SET', 'atlas:agentrun-pending-op:' .. ARGV[2], '0', 'EX', ARGV[3])
  redis.call('LREM', KEYS[1], 1, ARGV[1])
  return 1
`

/** False when the message could not be parked anywhere — the caller must not
 *  report it as queued. */
export async function enqueuePendingUserMessage(
  userId: string,
  sessionId: string,
  message: PendingUserMessage,
  rejectConflict = false,
): Promise<boolean> {
  const conflict = () => {
    if (rejectConflict)
      throw new AppError(
        409,
        'message_id_conflict',
        'This message ID was used for different content',
      )

    return false
  }

  // Mexerica (MEP-1574): a fire a reads check let through is never parked for another consumer.
  if (message.gateConsent) return false
  const key = pendingKey(userId, sessionId)
  const wakeUp = wakeUpKey(message)

  // Read from config rather than lib/redis's helper: that helper is mocked
  // process-wide by another suite, and this decision must not depend on which
  // test file ran first.
  if (!config.redis.enabled) {
    const queue = localQueues.get(key) ?? []

    const same = wakeUp && queue.find((parked) => wakeUpKey(parked) === wakeUp)

    if (same)
      return same.contentHash && message.contentHash && same.contentHash !== message.contentHash
        ? conflict()
        : true
    const later = queue.findIndex((entry) => queuedAfter(entry, message))

    if (later < 0) queue.push(message)
    else queue.splice(later, 0, message)
    localQueues.set(key, queue)

    return true
  }
  const raw = JSON.stringify(message)
  const op = randomUUID()
  const stored = await askRedis((c) =>
    c.eval(
      `
        local op = 'atlas:agentrun-pending-op:' .. ARGV[6]
        if redis.call('SET', op, '1', 'NX', 'EX', ARGV[7]) == false then
          return tonumber(redis.call('GET', op)) or 0
        end
        redis.call('SADD', KEYS[2], ARGV[3])
        local later = nil
        local seq = tonumber(ARGV[4])
        local scan = ARGV[2] ~= '' or seq ~= nil or ARGV[5] ~= ''
        for _, raw in ipairs(scan and redis.call('LRANGE', KEYS[1], 0, -1) or {}) do
          local ok, item = pcall(cjson.decode, raw)
          if ok and type(item) == 'table' and ((item.source == 'app' or item.computerWait) and 'app ' .. tostring(item.id)
            or item.source == 'agent.thread' and type(item.metadata) == 'table'
            and item.metadata.botTopicRelay and 'bot-topic ' .. tostring(item.id)
            or item.source == 'agent.thread' and string.sub(tostring(item.id), 1, 15) == 'thread-message-'
            and 'thread ' .. tostring(item.id)
            or item.heldMessage and 'held ' .. tostring(item.id)
            or item.rehearsal and 'rehearsal ' .. tostring(item.id)
            or item.routineRecovery and 'routine-recovery ' .. tostring(item.id)
            or item.source == 'agent.resource' and type(item.metadata) == 'table'
            and tostring(item.metadata.resourceUrl) .. ' ' ..
              (type(item.metadata.groupPauseVersion) == 'string' and item.metadata.groupPauseVersion .. ' ' or '') ..
              tostring(item.renderedText)) == ARGV[2] then
            if ARGV[8] ~= '' and type(item.contentHash) == 'string' and item.contentHash ~= ARGV[8] then
              redis.call('SET', op, '2', 'EX', ARGV[7])
              return 2
            end
            return 1
          end
          if not later and ok and type(item) == 'table' then
            if seq ~= nil and type(item.queueSequence) == 'number' then
              if item.queueSequence > seq then later = raw end
            elseif ARGV[5] ~= '' and type(item.receivedAt) == 'string' and item.receivedAt > ARGV[5] then
              later = raw
            end
          end
        end
        if later then redis.call('LINSERT', KEYS[1], 'BEFORE', later, ARGV[1])
        else redis.call('RPUSH', KEYS[1], ARGV[1]) end
        return 1
      `,
      2,
      key,
      QUEUED_SESSIONS_KEY,
      raw,
      wakeUp,
      queuedSession(userId, sessionId),
      typeof message.queueSequence === 'number' ? String(message.queueSequence) : '',
      message.computerWait ? message.receivedAt : '',
      op,
      ENQUEUE_OP_SECONDS,
      message.contentHash ?? '',
    ),
  )

  if (stored === 2) return conflict()
  if (stored === 1) return true
  // Redis never answered, so it may have stored it, or still will: the sender is told it was not
  // accepted, and it must not run.
  await settle(key, (c) => c.eval(WITHDRAW, 1, key, raw, op, ENQUEUE_OP_SECONDS))
  logEvent('error', 'agent.pending_messages.enqueue_failed', {
    user_id: userId,
    session_id: sessionId,
    source: message.source,
  })

  return false
}

/** Remove one parked message by id. Used when the active execution principal
 * changes during the claim/enqueue handshake; the sender is then told to
 * retry instead of leaving an undeliverable instruction behind. */
export async function removePendingUserMessage(
  userId: string,
  sessionId: string,
  messageId: string,
  waitId?: string,
): Promise<boolean> {
  const key = pendingKey(userId, sessionId)
  const local = localQueues.get(key) ?? []
  const localRemaining = local.filter(
    (message) => message.id !== messageId || message.computerWait?.waitId !== waitId,
  )
  const removedLocal = localRemaining.length !== local.length

  if (localRemaining.length > 0) localQueues.set(key, localRemaining)
  else localQueues.delete(key)
  const removedRedis = await tryRedis((c) =>
    c.eval(
      `
        local items = redis.call('LRANGE', KEYS[1], 0, -1)
        redis.call('DEL', KEYS[1])
        local removed = 0
        for _, raw in ipairs(items) do
          local ok, item = pcall(cjson.decode, raw)
          local heldId = ok and type(item) == 'table' and type(item.computerWait) == 'table'
            and item.computerWait.waitId or ''
          if ok and type(item) == 'table' and item.id == ARGV[1] and heldId == ARGV[2] then
            removed = 1
          else
            redis.call('RPUSH', KEYS[1], raw)
          end
        end
        return removed
      `,
      1,
      key,
      messageId,
      waitId ?? '',
    ),
  )

  return removedLocal || removedRedis === 1
}

/** Takes everything queued up to a held computer wait. Each message is taken in
 *  one atomic step, so two drains racing (a step boundary and the round boundary)
 *  cannot both deliver it. It stays reserved until its agent has it (queue-delivery). */
export async function drainPendingUserMessages(
  userId: string,
  sessionId: string,
  actorUserId?: string,
  sources?: readonly string[],
): Promise<PendingUserMessage[]> {
  const key = pendingKey(userId, sessionId)
  const matches = actorUserId ? parkedFor(userId, actorUserId, sources) : () => true
  const select = (queue: PendingUserMessage[]) => {
    const heldAt = queue.findIndex((message) => message.computerWait)

    return (heldAt < 0 ? queue : queue.slice(0, heldAt)).filter(matches)
  }
  const waiting = await askRedis((c) => c.lrange(key, 0, -1))
  const result = await takeStored(
    { userId, sessionId, key, index: QUEUED_SESSIONS_KEY },
    select(parseAll(waiting)),
    { forTurn: true },
  )
  const local = takeLocal(key)
  const selectedLocal = select(local)
  const selected = new Set(selectedLocal)
  const remaining = local.filter((message) => !selected.has(message))

  if (remaining.length > 0) localQueues.set(key, remaining)

  return [...selectedLocal, ...parseAll(result)]
}

/** One stored queue entry; null when it is unreadable, so it cannot swallow the rest. */
export function parsePending(raw: unknown): PendingUserMessage | null {
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as PendingUserMessage

    return typeof parsed?.renderedText === 'string' ? parsed : null
  } catch {
    return null
  }
}

const parseAll = (raws: unknown): PendingUserMessage[] =>
  (Array.isArray(raws) ? raws : []).map(parsePending).filter((m) => m !== null)

export async function hasPendingUserMessages(
  userId: string,
  sessionId: string,
  actorUserId?: string,
  sources?: readonly string[],
): Promise<boolean> {
  const key = pendingKey(userId, sessionId)

  if (actorUserId) return await someParked(key, parkedFor(userId, actorUserId, sources))

  if ((localQueues.get(key)?.length ?? 0) > 0) return true
  const length = await tryRedis((c) => c.llen(key))

  return typeof length === 'number' && length > 0
}

/** Which of these sessions have a message waiting, asked once for a whole page. */
export async function sessionsWithQueue(
  sessions: readonly { userId: string; sessionId: string }[],
): Promise<Set<string>> {
  const indexed = sessions.length
    ? await tryRedis((c) =>
        c.smismember(
          QUEUED_SESSIONS_KEY,
          ...sessions.map(({ userId, sessionId }) => queuedSession(userId, sessionId)),
        ),
      )
    : null

  return new Set(
    sessions
      .filter(
        ({ userId, sessionId }, i) =>
          indexed?.[i] === 1 || (localQueues.get(pendingKey(userId, sessionId))?.length ?? 0) > 0,
      )
      .map(({ sessionId }) => sessionId),
  )
}

/** Whether one acknowledged message is still waiting for a turn to consume it. */
export async function hasPendingUserMessage(
  userId: string,
  sessionId: string,
  messageId: string,
): Promise<boolean> {
  if (await someParked(pendingKey(userId, sessionId), (message) => message.id === messageId))
    return true
  // Taken by a turn whose agent does not have it yet: it may still go back.
  const reserved = await tryRedis((c) => c.hvals(claimsKey(userId, sessionId)))

  return (Array.isArray(reserved) ? reserved : []).some((value) => {
    const claim = JSON.parse(value) as { raw: string; turn?: boolean }

    return claim.turn === true && parseAll([claim.raw])[0]?.id === messageId
  })
}

async function someParked(key: string, matches: (message: PendingUserMessage) => boolean) {
  if ((localQueues.get(key) ?? []).some(matches)) return true
  const raw = await tryRedis((c) => c.lrange(key, 0, -1))

  return (Array.isArray(raw) ? raw : []).some((value) => {
    if (typeof value !== 'string') return false
    try {
      return matches(JSON.parse(value) as PendingUserMessage)
    } catch {
      return false
    }
  })
}

export async function clearPendingUserMessages(userId: string, sessionId: string): Promise<void> {
  const key = pendingKey(userId, sessionId)

  localQueues.delete(key)
  await tryRedis((c) => c.del(key))
}
