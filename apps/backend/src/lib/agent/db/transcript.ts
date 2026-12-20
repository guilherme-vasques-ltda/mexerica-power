// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { withTransaction } from '@/lib/db'
import { clearNextPromptFields } from '@/mexerica/next-prompt/store'
import { scheduleSearchDelete, writeMessagesAndIndex } from '@/mexerica/search/indexer'

import { fallbackTitle } from '../title-fallback'

import { upsertConversationShell } from './conversations'
import { agentConversations, agentMessages, withTeamScope } from './shared'
import { messageWrites, STORED_MESSAGE_FIELDS } from './transcript-message-writes'
import { withTranscriptWriteLock } from './transcript-write-lock'

import type { AgentConversation, AgentMessage } from './shared'
import type { ConversationTranscriptSync } from './transcript-types'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ClientSession, Filter } from 'mongodb'

/**
 * First `count` stored messages in transcript order. Reads by COUNT
 * (sort+limit), never by index arithmetic — racing persists can leave holes
 * in the stored index sequence, and `index < count` would then come up short
 * on every retry. The guard matters: Mongo treats `limit(0)` as unlimited.
 */
export async function getConversationMessagesHead(
  sessionId: string,
  userId: string,
  count: number,
): Promise<AgentMessage[]> {
  if (count <= 0) return []

  return await agentMessages().find({ sessionId, userId }).sort({ index: 1 }).limit(count).toArray()
}

export type { ConversationTranscriptSync } from './transcript-types'

function conversationShell(data: ConversationTranscriptSync, session?: ClientSession) {
  return upsertConversationShell(
    {
      sessionId: data.sessionId,
      userId: data.userId,
      teamId: data.teamId,
      title: data.preserveTitle ? '' : data.title,
      firstMessage: data.firstMessage,
      locale: data.locale,
      provider: data.provider,
      source: data.source,
      trigger: data.trigger,
      client: data.client,
      credentialAccess: data.credentialAccess,
      agentRuntime: data.agentRuntime,
      runtimeId: data.runtimeId,
      runtimeLabel: data.runtimeLabel,
      parentSessionId: data.parentSessionId,
      webhookId: data.webhookId,
      workspace: data.workspace,
    },
    session,
  )
}

export async function appendReceiptedTranscript(
  data: ConversationTranscriptSync,
  session: ClientSession,
) {
  await conversationShell(data, session)
  await appendMessages(data, session)
}

async function recordTranscript(
  data: ConversationTranscriptSync,
  count: number,
  now: Date,
  // An append's messages may be a recent window, whose first is not the conversation's.
  setFirstMessage = true,
  session?: ClientSession,
  endsInUser = data.messages.at(-1)?.role === 'user',
) {
  const set: Record<string, unknown> = {
    ...(setFirstMessage ? { firstMessage: data.firstMessage.slice(0, 500) } : {}),
    messageCount: count,
    transcriptUpdatedAt: now,
    transcriptWrittenAt: now,
    lastActiveAt: now,
    ...(data.teamId ? { teamId: data.teamId } : {}),
    ...(data.credentialAccess ? { credentialAccess: data.credentialAccess } : {}),
  }

  if (!data.preserveTitle) set.title = data.title || fallbackTitle(data.firstMessage)

  await agentConversations().updateOne(
    withTeamScope({ sessionId: data.sessionId, userId: data.userId }, data.teamId),
    { $set: set, ...(endsInUser ? { $unset: clearNextPromptFields } : {}) },
    { session },
  )
}

/** Makes the stored transcript exactly `data.messages`: what it omits is deleted. */
export async function syncConversationTranscriptUnlocked(
  data: ConversationTranscriptSync,
): Promise<{ isNew: boolean }> {
  const now = new Date()
  const messageIds = data.messages.map((message) => message.id)
  const shell = await conversationShell(data)

  let runtimeToolParts: unknown[] = []
  // Stored docs already at their incoming index; rewriting an identical one is
  // most of a long conversation's turn (every message, every send).
  const storedAt = new Map<number, AgentMessage>()
  const attribution = new Map<
    string,
    { metadata: MessageMetadata; role: 'user' | 'assistant'; parts: unknown[] }
  >()

  if (data.messages.length === 0) {
    await agentMessages().deleteMany({
      sessionId: data.sessionId,
      userId: data.userId,
    })
    scheduleSearchDelete(data)
  } else {
    const incomingMessageIds = new Set(messageIds)
    const incomingMessageIdByIndex = new Map(
      data.messages.map((message, index) => [index, message.id]),
    )
    const incomingIndexByMessageId = new Map(
      data.messages.map((message, index) => [message.id, index]),
    )
    const existingMessages = await agentMessages()
      .find(
        { sessionId: data.sessionId, userId: data.userId },
        { projection: STORED_MESSAGE_FIELDS },
      )
      .toArray()

    for (const message of existingMessages) {
      if (message.metadata)
        attribution.set(message.messageId, {
          metadata: message.metadata,
          role: message.role,
          parts: message.parts,
        })
    }
    runtimeToolParts = existingMessages.flatMap((message) => message.parts ?? [])
    const staleMessages = existingMessages.filter((message) => {
      if (!message._id) return false
      const incomingMessageId = incomingMessageIdByIndex.get(message.index)
      const incomingIndex = incomingIndexByMessageId.get(message.messageId)
      const stale =
        message.index >= data.messages.length ||
        !incomingMessageIds.has(message.messageId) ||
        incomingMessageId !== message.messageId ||
        incomingIndex !== message.index

      if (!stale) storedAt.set(message.index, message)

      return stale
    })

    if (staleMessages.length > 0) {
      await agentMessages().deleteMany({ _id: { $in: staleMessages.map((m) => m._id!) } })
      scheduleSearchDelete(data, staleMessages)
    }
  }

  const writes = await messageWrites(data, { attribution, runtimeToolParts, storedAt, now })

  await writeMessagesAndIndex(data, writes, { ordered: false })
  await recordTranscript(data, data.messages.length, now)

  return shell
}

/**
 * Stores what a turn adds, after everything already stored. A turn's view of
 * the earlier messages is model input rebuilt from storage, and may have lost
 * parts it cannot represent (an attachment-only message, a steering receipt),
 * so it never rewrites or deletes a stored message. Returns the stored count.
 */
// The added messages' tool calls are the turn's own, so their runtime results are recent.
const TOOL_RESULT_WINDOW = 200

/** Stored parts of the tool calls `messages` carry, whose runtime results they must keep. */
async function storedToolParts(
  scope: { userId: string; sessionId: string },
  messages: ConversationTranscriptSync['messages'],
  nextIndex: number,
  session?: ClientSession,
): Promise<unknown[]> {
  const ids = messages.flatMap((message) =>
    message.parts.flatMap((part) => {
      const id = (part as { toolCallId?: unknown } | null)?.toolCallId

      return typeof id === 'string' ? [id] : []
    }),
  )

  if (ids.length === 0) return []
  const stored = await agentMessages()
    .find(
      // Bounded by index: toolCallId is not indexed, and a long session holds tens of thousands.
      {
        ...scope,
        index: { $gte: nextIndex - TOOL_RESULT_WINDOW },
        'parts.toolCallId': { $in: ids },
      },
      { projection: { parts: 1 }, session },
    )
    .toArray()

  return stored.flatMap((message) => message.parts ?? [])
}

type TranscriptAppend = { isNew: boolean; count: number; lastIndex: number }

export function appendTranscriptMessages(
  data: ConversationTranscriptSync,
): Promise<TranscriptAppend>
export function appendTranscriptMessages(
  data: ConversationTranscriptSync,
  requireConversation: Filter<AgentConversation>,
  beforeAppend?: (session: ClientSession) => Promise<void>,
  afterAppend?: (session: ClientSession) => Promise<void>,
): Promise<TranscriptAppend | undefined>
export async function appendTranscriptMessages(
  data: ConversationTranscriptSync,
  requireConversation?: Filter<AgentConversation>,
  beforeAppend?: (session: ClientSession) => Promise<void>,
  afterAppend?: (session: ClientSession) => Promise<void>,
): Promise<TranscriptAppend | undefined> {
  return await withTranscriptWriteLock(data.sessionId, data.userId, async () => {
    if (!requireConversation) {
      const shell = await conversationShell(data)

      return { ...shell, ...(await appendMessages(data)) }
    }

    let appended: TranscriptAppend | undefined

    await withTransaction(async (session) => {
      appended = undefined
      const guard = await agentConversations().updateOne(
        { ...requireConversation, sessionId: data.sessionId, userId: data.userId },
        { $inc: { messageCount: 1 } },
        { session },
      )

      if (!guard.matchedCount) return
      if (beforeAppend) await beforeAppend(session)
      appended = { isNew: false, ...(await appendMessages(data, session)) }
      if (afterAppend) await afterAppend(session)
    })

    return appended
  })
}

async function appendMessages(data: ConversationTranscriptSync, session?: ClientSession) {
  const now = new Date()
  const scope = { userId: data.userId, sessionId: data.sessionId }
  // Each read is served by an index: a long session holds tens of thousands of messages.
  const readStored = () =>
    agentMessages()
      .find(
        { ...scope, messageId: { $in: data.messages.map((message) => message.id) } },
        { projection: { messageId: 1 }, session },
      )
      .toArray()
  const readLast = () =>
    agentMessages().findOne(scope, { sort: { index: -1 }, projection: { index: 1 }, session })
  const readCount = () => agentMessages().countDocuments(scope, { session })
  const [stored, last, before] = session
    ? [await readStored(), await readLast(), await readCount()]
    : await Promise.all([readStored(), readLast(), readCount()])
  const storedIds = new Set(stored.map((message) => message.messageId))
  const offset = (last?.index ?? -1) + 1
  const added = { ...data, messages: data.messages.filter((m) => !storedIds.has(m.id)) }
  const writes = await messageWrites(added, {
    attribution: new Map(),
    runtimeToolParts: await storedToolParts(scope, added.messages, offset, session),
    storedAt: new Map(),
    now,
    offset,
  })

  await writeMessagesAndIndex(data, writes, { ordered: false, session })
  // By count, like getConversationMessagesHead: racing persists can leave index holes.
  const count = before + added.messages.length

  await recordTranscript(
    data,
    count,
    now,
    before === 0,
    session,
    added.messages.at(-1)?.role === 'user',
  )

  // The newest index this append knows: a later message, even a racing one, lands above it.
  return { count, lastIndex: offset + added.messages.length - 1 }
}

export async function syncConversationTranscript(
  data: ConversationTranscriptSync,
): Promise<{ isNew: boolean }> {
  return await withTranscriptWriteLock(data.sessionId, data.userId, () =>
    syncConversationTranscriptUnlocked(data),
  )
}
