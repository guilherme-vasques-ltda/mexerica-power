// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One queue per session, in arrival order, for people's sends and agents' messages alike.
import { config } from '@/config'
import { answeringMessages } from '@/mexerica/chat-connect-reply'
import { stabilizeBeforeComputerWait } from '@/mexerica/computer-wait/barrier'
import { readQueueAndEpochs, requeueLocalAtHead } from '@/mexerica/message-queue-snapshot'
import { isPauseNote } from '@/mexerica/turn-pause/actor'

import { requiresOwnTurn, TRANSCRIPT_SOURCES } from './pending-message-types'
import {
  localQueues,
  pendingKey,
  QUEUED_SESSIONS_KEY,
  queuedSession,
  tryRedis,
} from './pending-messages'
import { reorderEpochKey, REQUEUE_HEAD_LUA, requeueHeadArgs } from './pending-replace'

import type { PendingUserMessage } from './pending-message-types'

function parse(raw: unknown): PendingUserMessage | null {
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as PendingUserMessage

    return typeof parsed?.renderedText === 'string' ? parsed : null
  } catch {
    return null
  }
}

/** Everything queued for a session, oldest first, or null when Redis cannot be read. */
export async function readPendingUserMessages(
  userId: string,
  sessionId: string,
): Promise<PendingUserMessage[] | null> {
  const key = pendingKey(userId, sessionId)
  const raw = await tryRedis((c) => c.lrange(key, 0, -1))

  if (config.redis.enabled && !Array.isArray(raw)) return null
  const stored = (Array.isArray(raw) ? raw : []).map(parse).filter((m) => m !== null)

  return [...(localQueues.get(key) ?? []), ...stored]
}

export const listPendingUserMessages = async (userId: string, sessionId: string) =>
  (await readPendingUserMessages(userId, sessionId)) ?? [
    ...(localQueues.get(pendingKey(userId, sessionId)) ?? []),
  ]

/**
 * The questions queued messages answer or dismiss, each with the message: a
 * reply typed in the chat, or the notice of a card's answer.
 */
export async function queuedAnswers(
  userId: string,
  sessionId: string,
): Promise<Map<string, PendingUserMessage>> {
  const answers = new Map<string, PendingUserMessage>()

  for (const message of await answeringMessages(userId, sessionId, listPendingUserMessages)) {
    const id = message.answers?.id ?? message.chat?.decisionReplyTo

    if (id && !answers.has(id)) answers.set(id, message)
  }

  return answers
}

const isTranscriptMessage = (message: PendingUserMessage) =>
  (TRANSCRIPT_SOURCES as readonly string[]).includes(message.source)

// An agent or a resource event speaks for no person: it never joins a person's turn.
const AGENT_SOURCES: readonly string[] = ['agent.thread', 'agent.resource']

/** Keep transcript entries together until the next message that needs its own turn. */
export function queueHead(
  queue: readonly PendingUserMessage[],
  ownerUserId: string,
): PendingUserMessage[] {
  const waiting = queue.filter(
    (message) =>
      isTranscriptMessage(message) &&
      (message.chat !== undefined ||
        isPauseNote(message) ||
        (message.actorUserId ?? ownerUserId) === ownerUserId),
  )
  const chat = waiting.findIndex(requiresOwnTurn)

  if (chat === 0) return waiting.slice(0, 1)

  return chat === -1 ? waiting : waiting.slice(0, chat)
}

export async function hasQueuedTranscriptMessage(userId: string, sessionId: string) {
  const queued = await readPendingUserMessages(userId, sessionId)

  return queued === null || queueHead(queued, userId).length > 0
}

export async function runnableQueueWithEpochs(
  userId: string,
  sessionId: string,
  dispatchingWaitId?: string,
) {
  return stabilizeBeforeComputerWait(
    userId,
    sessionId,
    () => readQueueAndEpochs(userId, sessionId, parse),
    dispatchingWaitId,
  )
}

export const runnableQueue = async (userId: string, sessionId: string) =>
  (await runnableQueueWithEpochs(userId, sessionId)).queue

export async function hasWaitingMessageFrom(
  userId: string,
  sessionId: string,
  actorUserId: string,
) {
  return (await listPendingUserMessages(userId, sessionId)).some(
    (message) =>
      (message.chat ? message.chat.composer === true : !AGENT_SOURCES.includes(message.source)) &&
      (message.actorUserId ?? userId) === actorUserId,
  )
}

const takeKey = (message: PendingUserMessage) =>
  JSON.stringify([message.id, message.computerWait?.waitId])

/**
 * Remove exactly these messages. Each stored entry is removed by its own value,
 * so of two drains racing for one message only one gets it.
 */
export async function takePendingUserMessages(
  userId: string,
  sessionId: string,
  messages: readonly PendingUserMessage[],
): Promise<PendingUserMessage[]> {
  if (messages.length === 0) return []
  const key = pendingKey(userId, sessionId)
  const keys = new Set(messages.map(takeKey))
  const matches = (message: PendingUserMessage) => keys.has(takeKey(message))
  const taken = new Set<string>()
  const local = localQueues.get(key) ?? []
  const remaining = local.filter((message) => !matches(message))

  for (const message of local) if (matches(message)) taken.add(message.id)
  if (remaining.length > 0) localQueues.set(key, remaining)
  else localQueues.delete(key)
  const raw = await tryRedis((c) => c.lrange(key, 0, -1))

  for (const value of Array.isArray(raw) ? raw : []) {
    const message = parse(value)

    if (!message || !matches(message) || taken.has(message.id)) continue
    if ((await tryRedis((c) => c.lrem(key, 1, value))) === 1) taken.add(message.id)
  }

  return messages.filter((message) => taken.has(message.id))
}

/**
 * Put messages a refused turn took back at the front, in their order. With
 * `waiting`, the first one never left the queue: it is replaced where it waits,
 * and not put back if it was taken back meanwhile.
 */
export async function requeuePendingAtHead(
  userId: string,
  sessionId: string,
  messages: readonly PendingUserMessage[],
  waiting = false,
  expectedEpoch?: number,
): Promise<void> {
  // Mexerica (MEP-1574): a fire a reads check let through is never put back for another consumer.
  messages = messages.filter((message) => !message.gateConsent)
  if (messages.length === 0) return
  const key = pendingKey(userId, sessionId)
  const head = waiting ? messages[0] : undefined

  if (!config.redis.enabled) {
    const queue = localQueues.get(key) ?? []
    const next = head
      ? requeueLocalAtHead(key, queue, messages, expectedEpoch)
      : [...messages, ...queue]

    if (next.length > 0) localQueues.set(key, next)

    return
  }
  const session = queuedSession(userId, sessionId)
  const args = requeueHeadArgs(session, messages, waiting, expectedEpoch)

  await tryRedis((c) =>
    c.eval(
      REQUEUE_HEAD_LUA,
      3,
      key,
      QUEUED_SESSIONS_KEY,
      reorderEpochKey(userId, sessionId),
      ...args,
    ),
  )
}

/**
 * A queued send's turn is over: it takes the message it ran, as it was launched.
 * One the turn put back is stored anew, counted, and stays; one taken back is gone.
 */
export async function takeLaunched(
  userId: string,
  sessionId: string,
  message: PendingUserMessage,
): Promise<void> {
  const key = pendingKey(userId, sessionId)
  const value = JSON.stringify(message)
  const queue = localQueues.get(key) ?? []
  const rest = queue.filter((entry) => JSON.stringify(entry) !== value)

  if (rest.length > 0) localQueues.set(key, rest)
  else localQueues.delete(key)
  await tryRedis((c) => c.lrem(key, 1, value))
}

/**
 * What a starting turn folds in besides its own input: only messages its own
 * sender parked, never an agent's. A channel turn also takes its actor's
 * channel messages, since only it can answer there.
 */
export async function takeTurnQueue(
  userId: string,
  sessionId: string,
  actorUserId: string,
  channelTurn?: boolean,
  /** Mexerica (MEP-1574): what a paused turn lets join, when one holds the queue. */
  admits: (message: PendingUserMessage) => boolean = () => true,
): Promise<PendingUserMessage[]> {
  const queue = await runnableQueue(userId, sessionId)
  const heldAt = queue.findIndex((message) => message.computerWait)
  const own = (heldAt < 0 ? queue : queue.slice(0, heldAt)).filter(
    (message) =>
      !AGENT_SOURCES.includes(message.source) &&
      (message.actorUserId ?? userId) === actorUserId &&
      !message.chat &&
      admits(message) &&
      (channelTurn || isTranscriptMessage(message)),
  )

  return takePendingUserMessages(userId, sessionId, own)
}

const PENDING_PREFIX = 'atlas:agentrun-pending:'

const REMOVE_EMPTY_SESSION = `if redis.call('EXISTS', KEYS[1]) == 0 then return redis.call('SREM', KEYS[2], ARGV[1]) end return 0`

export async function scanQueuedSessions(
  cursor: string,
  shared = true,
): Promise<{ cursor: string; sessions: { userId: string; sessionId: string }[] }> {
  const local =
    cursor === '0' ? [...localQueues.keys()].map((key) => key.slice(PENDING_PREFIX.length)) : []
  const page = shared
    ? await tryRedis((c) => c.sscan(QUEUED_SESSIONS_KEY, cursor, 'COUNT', 200))
    : null
  const members = [...new Set([...local, ...(page?.[1] ?? [])])]
  // Every queue of the page in one round trip.
  const stored =
    page && members.length
      ? await tryRedis((c) =>
          members
            .reduce((write, member) => write.lrange(PENDING_PREFIX + member, 0, -1), c.pipeline())
            .exec(),
        )
      : null
  const sessions: { userId: string; sessionId: string }[] = []

  for (const [i, member] of members.entries()) {
    const [userId, ...rest] = member.split(':')
    const sessionId = rest.join(':')

    if (!userId || !sessionId) continue
    const key = pendingKey(userId, sessionId)
    const [error, raw] = stored?.[i] ?? [null, null]
    const read = Array.isArray(raw) && !error

    if (read && raw.length === 0 && !localQueues.has(key)) {
      // Gone: leave the index, unless a queue was stored since the read.
      await tryRedis((c) => c.eval(REMOVE_EMPTY_SESSION, 2, key, QUEUED_SESSIONS_KEY, member))
      continue
    }
    const queue = [
      ...(localQueues.get(key) ?? []),
      ...(read ? raw : []).map(parse).filter((m) => m !== null),
    ]

    // A queue that could not be read is tried; start() reads it again.
    if ((!read && page) || queueHead(queue, userId).length > 0) sessions.push({ userId, sessionId })
  }

  // Without the index read, start over: the next tick looks at this process's queues again.
  return { cursor: page ? page[0] : '0', sessions }
}
