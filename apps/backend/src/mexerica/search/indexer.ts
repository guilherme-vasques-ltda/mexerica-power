// Original clean-room implementation for Mexerica (MEP-898).
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { isBerga } from '@/mexerica/berga/marker'

import { loadAttachmentTextsForGroups, mergeAttachmentTexts } from './attachment-text-contract'
import { extractPartsForSearch, extractSenderName } from './extract-parts'
import { attachmentTexts, messageSearchIndex } from './store'
import { MESSAGE_SEARCH_INDEX_VERSION } from './types'

import type { AttachmentTextDoc, MessageSearchDoc } from './types'
import type { AgentMessage } from '@/lib/agent/db/shared'

export type IndexableMessage = Pick<
  AgentMessage,
  'messageId' | 'index' | 'role' | 'parts' | 'metadata' | 'createdAt' | 'updatedAt'
>

export type IndexerDeps = {
  conversationsCollection?: () => ReturnType<typeof agentConversations>
  messageSearchIndexCollection?: () => ReturnType<typeof messageSearchIndex>
  attachmentTextsCollection?: () => ReturnType<typeof attachmentTexts>
  now?: () => Date
}

export function messageSearchDocId(sessionId: string, messageId: string): string {
  return `${sessionId}:${messageId}`
}

export function buildMessageSearchDoc(args: {
  teamId: string
  sessionId: string
  ownerUserId: string
  message: IndexableMessage
  storedAttachmentTexts?: readonly AttachmentTextDoc[]
  now?: Date
}): MessageSearchDoc | null {
  const { teamId, sessionId, ownerUserId, message } = args
  const now = args.now ?? new Date()
  const extracted = extractPartsForSearch(message.parts)
  const groupIds = new Set(
    extracted.attachments.map((entry) => entry.groupId).filter((id): id is string => Boolean(id)),
  )
  const relevantTexts = (args.storedAttachmentTexts ?? []).filter((doc) =>
    groupIds.has(doc.groupId),
  )
  const merged = mergeAttachmentTexts(extracted.attachments, relevantTexts)

  if (!extracted.messageText && !merged.attachmentNames && !merged.attachmentText) {
    return null
  }

  const senderName = extractSenderName(message.metadata)

  return {
    _id: messageSearchDocId(sessionId, message.messageId),
    teamId,
    sessionId,
    ownerUserId,
    messageId: message.messageId,
    messageIndex: message.index,
    role: message.role,
    ...(senderName ? { senderName } : {}),
    messageText: extracted.messageText,
    attachmentNames: merged.attachmentNames,
    attachmentText: merged.attachmentText,
    attachments: merged.attachments,
    messageCreatedAt: message.createdAt,
    indexedAt: now,
    indexVersion: MESSAGE_SEARCH_INDEX_VERSION,
  }
}

async function resolveTargetTeamId(
  args: {
    teamId?: string
    sessionId: string
    ownerUserId: string
  },
  deps?: IndexerDeps,
): Promise<string | undefined> {
  if (args.teamId) return args.teamId
  const conv = await (deps?.conversationsCollection ?? agentConversations)().findOne(
    { sessionId: args.sessionId, userId: args.ownerUserId },
    { projection: { teamId: 1, external: 1, 'metadata.source': 1, 'metadata.trigger.id': 1 } },
  )

  if (!conv?.teamId || conv.external || isBerga(conv)) return undefined
  const triggerId = (conv.metadata as { trigger?: { id?: string } } | undefined)?.trigger?.id

  return triggerId ? undefined : conv.teamId
}

export async function indexMessageBatch(
  args: {
    teamId?: string
    sessionId: string
    ownerUserId: string
    messages: readonly IndexableMessage[]
    source?: string
    hasTrigger?: boolean
  },
  deps?: IndexerDeps,
): Promise<void> {
  if (args.messages.length === 0) return
  if (args.source === 'agent.berga' || args.hasTrigger) return

  const teamId = await resolveTargetTeamId(args, deps)

  if (!teamId) return

  const groupIds: string[] = []

  for (const message of args.messages) {
    const { attachments } = extractPartsForSearch(message.parts)

    for (const attachment of attachments) {
      if (attachment.groupId) groupIds.push(attachment.groupId)
    }
  }

  // A text belongs to the conversation it was read for: naming another's group brings nothing.
  const storedTexts = (
    await loadAttachmentTextsForGroups(teamId, groupIds, {
      attachmentTextsCollection: deps?.attachmentTextsCollection,
    })
  ).filter((stored) => !stored.sessionId || stored.sessionId === args.sessionId)
  const now = (deps?.now ?? (() => new Date()))()
  const operations = args.messages.map((message) => {
    const doc = buildMessageSearchDoc({
      teamId,
      sessionId: args.sessionId,
      ownerUserId: args.ownerUserId,
      message,
      storedAttachmentTexts: storedTexts,
      now,
    })

    if (!doc) {
      return {
        deleteOne: { filter: { _id: messageSearchDocId(args.sessionId, message.messageId) } },
      }
    }

    return {
      updateOne: {
        filter: { _id: doc._id },
        update: { $set: doc },
        upsert: true,
      },
    }
  })

  if (operations.length === 0) return
  await (deps?.messageSearchIndexCollection ?? messageSearchIndex)().bulkWrite(operations, {
    ordered: false,
  })
}

export async function deleteIndexedMessages(
  args: {
    sessionId: string
    teamId?: string
    messageIds?: readonly string[]
    /** Files the conversation still has: a message rewritten under another id keeps their text. */
    keptGroupIds?: readonly string[]
  },
  deps?: IndexerDeps,
): Promise<void> {
  const filter: Record<string, unknown> = {
    sessionId: args.sessionId,
    ...(args.teamId ? { teamId: args.teamId } : {}),
    ...(args.messageIds && args.messageIds.length > 0
      ? { messageId: { $in: [...args.messageIds] } }
      : {}),
  }

  const index = (deps?.messageSearchIndexCollection ?? messageSearchIndex)()
  const texts = (deps?.attachmentTextsCollection ?? attachmentTexts)()
  const { sessionId } = args
  const kept = [...(args.keptGroupIds ?? [])]

  if (!args.messageIds?.length) {
    await index.deleteMany(filter)
    await texts.deleteMany({ sessionId, groupId: { $nin: kept } })

    return
  }
  const gone: string[] = await index.distinct('attachments.groupId', filter)

  await index.deleteMany(filter)
  if (!gone.length) return
  // A file still sent by another message of the conversation keeps its text.
  const still: string[] = await index.distinct('attachments.groupId', {
    sessionId,
    'attachments.groupId': { $in: gone },
  })

  await texts.deleteMany({
    sessionId,
    groupId: { $in: gone.filter((id) => !still.includes(id) && !kept.includes(id)) },
  })
}

type IndexedMessages = { sessionId: string; messages: readonly IndexableMessage[] }

let messagesIndexed: ((args: IndexedMessages) => void) | undefined

/** Who is told of messages just written and indexed; the history the backfill indexes is not told. */
export function onMessagesIndexed(listener: typeof messagesIndexed): void {
  messagesIndexed = listener
}

export function scheduleMessagesIndexSync(args: {
  teamId?: string
  sessionId: string
  ownerUserId: string
  messages: readonly IndexableMessage[]
  source?: string
  hasTrigger?: boolean
}): void {
  if (args.messages.length === 0) return
  void Promise.resolve()
    .then(() => indexMessageBatch(args))
    .then(() => messagesIndexed?.(args))
    .catch((error: unknown) => {
      logError('mexerica.search.index_sync_failed', error, { sessionId: args.sessionId })
    })
}

export function scheduleSessionMessagesDelete(args: {
  sessionId: string
  teamId?: string
  messageIds?: readonly string[]
  keptGroupIds?: readonly string[]
}): void {
  if (args.messageIds?.length === 0) return
  void Promise.resolve()
    .then(() => deleteIndexedMessages(args))
    .catch((error: unknown) => {
      logError('mexerica.search.index_delete_failed', error, { sessionId: args.sessionId })
    })
}

export function scheduleSearchDelete(
  data: {
    sessionId: string
    teamId?: string
    messages?: readonly { parts: readonly unknown[] }[]
  },
  staleMessages?: readonly { messageId: string }[],
): void {
  const messageIds = staleMessages?.map((message) => message.messageId)

  const keptGroupIds = data.messages?.flatMap(({ parts }) =>
    extractPartsForSearch(parts).attachments.flatMap(({ groupId }) => groupId ?? []),
  )

  scheduleSessionMessagesDelete({
    sessionId: data.sessionId,
    teamId: data.teamId,
    messageIds,
    keptGroupIds,
  })
}

type TranscriptWriteOp = {
  updateOne: {
    filter: { index: number }
    update: {
      $set: {
        messageId: string
        role: 'user' | 'assistant'
        parts: unknown[]
        metadata?: NonNullable<IndexableMessage['metadata']>
        updatedAt: Date
      }
      $setOnInsert: { createdAt: Date }
    }
  }
}

export function scheduleSearchSyncFromWrites(
  data: {
    teamId?: string
    sessionId: string
    userId: string
    source?: string
    trigger?: object
  },
  writes: readonly TranscriptWriteOp[],
): void {
  if (writes.length === 0) return
  scheduleMessagesIndexSync({
    teamId: data.teamId,
    sessionId: data.sessionId,
    ownerUserId: data.userId,
    source: data.source,
    hasTrigger: Boolean(data.trigger),
    messages: writes.map(({ updateOne: { filter, update } }) => ({
      index: filter.index,
      messageId: update.$set.messageId,
      role: update.$set.role,
      parts: update.$set.parts,
      metadata: update.$set.metadata,
      createdAt: update.$setOnInsert.createdAt,
      updatedAt: update.$set.updatedAt,
    })),
  })
}

/** Writes the transcript messages, then queues their search index sync. */
export async function writeMessagesAndIndex(
  data: Parameters<typeof scheduleSearchSyncFromWrites>[0],
  writes: TranscriptWriteOp[],
  options: Parameters<ReturnType<typeof agentMessages>['bulkWrite']>[1],
): Promise<void> {
  if (writes.length > 0) await agentMessages().bulkWrite(writes, options)
  scheduleSearchSyncFromWrites(data, writes)
}
