// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
// From the registry-free stamp module, NOT runtime.ts — runtime pulls the
// provider registry, whose native adapter reaches identity.ts and back into
// this file (import cycle).
import { withoutPersonalRecallNotice } from '@/lib/agent/memory-slots/recall-notice'
import { resolveForNewSession } from '@/lib/agent/memory-slots/session-stamp'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { admitToProject } from '@/lib/identity/token-team-scope'
import { queueWebhookEvents } from '@/lib/webhooks/store'
import { wasDeletedWithBot } from '@/mexerica/bot-deletion/store'
import { visitBelow } from '@/mexerica/projects/agents/child'
import { readPrepared } from '@/mexerica/request-reads/reads'
import { bornIn } from '@/mexerica/projects/vault/above'

import { fallbackTitle } from '../title-fallback'

import { initialReadGrants, readableConversationScope } from './access'
import { recordAgentEvent } from './events'
import { withLinks } from './resource-links'
import { agentConversations, agentMessages, withTeamScope } from './shared'
import { redacted } from './transcript-message-writes'
import { withoutStoredInstructions } from './transcript-tool-output'
import { initialWatcherIds } from './watch'

import type { ConversationShellInput } from './conversation-shell-input'
import type {
  AgentConversation,
  AgentCredentialAccess,
  ConversationPreviewAttachment,
  ConversationPreviewContext,
  AgentMessage,
} from './shared'
import type { ConversationTimelineEvent } from './timeline-events'

export {
  buildModelFallbackMark,
  getConversationModelFallbackModelId,
  markConversationModelFallbackActive,
  pickModelFallbackModelId,
} from './conversations-model-fallback'

export async function upsertConversationShell(
  data: ConversationShellInput,
  session?: import('mongodb').ClientSession,
  inserted?: (row: Record<string, unknown>) => void,
): Promise<{ isNew: boolean }> {
  // Mexerica: the id of a deleted Bot, or of what went with it, is never used again (MEP-1606).
  if (await wasDeletedWithBot(data.sessionId))
    throw new AppError(409, 'bot_deleted', 'This Bot was deleted.')
  // Mexerica (MEP-1974): work a project's Bot opens is within its reach from this write on.
  if (data.projectWork) admitToProject(data.sessionId)
  // Mexerica (MEP-2961): work a cited Agent opens keeps the limit of the project it answered in.
  const visit = data.parentSessionId ? await visitBelow(data) : undefined
  const now = new Date()
  // MongoDB rejects a field in both $setOnInsert and $set, so default only an empty title here.
  const setOnInsert: Record<string, unknown> = {
    sessionId: data.sessionId,
    userId: data.userId,
    // Immutable memory-backend stamp (SPI decision 4 / A3): lives ONLY in
    // $setOnInsert so later upserts can never re-route a running session.
    memoryProvider: resolveForNewSession({ teamId: data.teamId ?? null }).providerId,
    firstMessage: data.firstMessage.slice(0, 500),
    messageCount: 0,
    createdAt: now,
    watcherIds: initialWatcherIds(data.userId, data),
    ...initialReadGrants(data.source, data.parentGrants),
    ...(data.agentRuntime ? { agentRuntime: data.agentRuntime } : {}),
    ...(data.runtimeId ? { runtimeId: data.runtimeId, runtimeLabel: data.runtimeLabel } : {}),
    ...(data.initialModel ? { initialSessionConfig: { model: data.initialModel } } : {}),
    ...(data.parentSessionId ? { parentSessionId: data.parentSessionId } : {}),
    ...(data.botTopicOf ? { botTopicOf: data.botTopicOf } : {}),
    ...(data.botTopicInstructions ? { botTopicInstructions: data.botTopicInstructions } : {}),
    ...(data.botTopicModel ? { botTopicModel: data.botTopicModel } : {}),
    ...(data.webhookId ? { webhookId: data.webhookId } : {}),
    ...(data.delegation ? { delegation: data.delegation } : {}),
    ...(data.originChannelIds?.length ? { originChannelIds: data.originChannelIds } : {}),
    ...(data.jobStopPoints?.length ? { jobStopPoints: data.jobStopPoints } : {}),
    ...(data.kind ? { kind: data.kind } : {}),
    ...(data.importedGroup
      ? {
          group: true,
          titleManuallySet: true,
          ...(data.importedGroup.lead ? { leadAgentSessionId: data.importedGroup.lead } : {}),
        }
      : {}),
    ...(data.bot
      ? {
          avatar: data.bot.avatar,
          ...(data.bot.visualOnlyAvatar ? { visualOnlyAvatar: true } : {}),
          ...(data.bot.background ? { avatarBackground: data.bot.background } : {}),
          ...(data.bot.public ? { public: true } : {}),
          ...(data.bot.reserved ? { reservedFromBots: true as const } : {}),
          ...(data.bot.projectBotOf
            ? { projectBotOf: data.bot.projectBotOf, mexericaProjectId: data.bot.projectBotOf }
            : {}),
          ...(data.bot.madeByOwner ? { madeByOwner: true as const } : {}),
          ...(data.bot.migratedBot ? { migratedBot: true } : {}),
          titleManuallySet: true,
          timelineEvents: [data.bot.change],
        }
      : {}),
    ...(data.instructions ? { instructions: data.instructions } : {}),
    ...(data.botStarter ? { botStarter: data.botStarter } : {}),
    ...(data.botOnboarding ? { botOnboarding: data.botOnboarding } : {}),
    ...(data.workspace ? { workspace: data.workspace } : {}),
    ...(data.readChrome ? { mexericaChromeReadAt: now } : {}),
    ...(data.projectWork
      ? {
          mexericaProjectId: data.projectWork.projectId,
          projectBotId: data.projectWork.botId,
        }
      : await bornIn(data)),
    ...(visit ? { projectVisit: visit, mexericaProjectId: visit.projectId } : {}),
    ...(data.source === 'webhook' ? { webhookDispatched: true as const } : {}),
    metadata: {
      locale: data.locale,
      provider: data.provider,
      ...(data.source ? { source: data.source } : {}),
      ...(data.trigger ? { trigger: data.trigger } : {}),
      ...(data.client ? { client: data.client } : {}),
    },
  }

  if (!data.title) setOnInsert.title = fallbackTitle(data.firstMessage)
  else if (data.titleChosen) setOnInsert.titleNamed = data.title
  const fields = {
    lastActiveAt: now,
    ...(data.teamId ? { teamId: data.teamId } : {}),
    ...(data.title ? { title: data.title } : {}),
    ...(data.credentialAccess ? { credentialAccess: data.credentialAccess } : {}),
  }
  const result = await agentConversations().updateOne(
    withTeamScope({ sessionId: data.sessionId, userId: data.userId }, data.teamId),
    data.delegation || data.bot?.migratedBot || data.importedGroup || inserted
      ? { $setOnInsert: { ...setOnInsert, ...fields } }
      : { $setOnInsert: setOnInsert, $set: fields },
    // Only a group chat is stored without a runtime; anything else updates an existing one.
    { upsert: Boolean(data.agentRuntime) || data.kind === 'channel', session },
  )

  if (result.matchedCount === 0 && result.upsertedCount === 0)
    throw new AppError(409, 'runtime_required', 'Choose an agent before starting a conversation.')
  // Asked again after the write: the deletion may have been confirmed meanwhile.
  if (result.upsertedId && (await wasDeletedWithBot(data.sessionId))) {
    await agentConversations().deleteOne({ _id: result.upsertedId }, { session })
    throw new AppError(409, 'bot_deleted', 'This Bot was deleted.')
  }

  if (inserted) {
    if (!result.upsertedId) throw new Error('Import destination already exists')
    inserted({ _id: result.upsertedId, ...setOnInsert, ...fields })
  }
  if (result.upsertedCount > 0 && data.webhookId)
    queueWebhookEvents(data.sessionId, 'session.started')

  return { isNew: result.upsertedCount > 0 }
}

// Per-turn memory resolution read (Phase 2 chat-path swap): the stamp is a
// property of the conversation itself, independent of the viewing user, so
// this deliberately reads by sessionId alone (shared-conversation turns must
// resolve the owner's stamp, not re-derive one). Undefined = unstamped legacy
// doc OR the doc has not landed yet (brand-new conversation racing its own
// accepted-turn upsert) — both resolve to the global default downstream.
export async function getConversationMemoryProvider(
  sessionId: string,
): Promise<string | undefined> {
  const doc = await agentConversations().findOne(
    { sessionId },
    { projection: { _id: 0, memoryProvider: 1 } },
  )

  return doc?.memoryProvider
}

// Lazy write-once stamp for pre-stamp legacy conversations: the filter is the
// once-guard — a doc that already carries ANY stamp never matches, so a racing
// upsert/stamp pair can never re-route a session (SPI decision 4). Missing doc
// (accepted-turn upsert not landed yet) matches nothing; that upsert's
// $setOnInsert stamps the same resolved default itself.
export async function stampConversationMemoryProvider(
  sessionId: string,
  providerId: string,
): Promise<void> {
  await agentConversations().updateOne(
    { sessionId, memoryProvider: { $exists: false } },
    { $set: { memoryProvider: providerId } },
  )
}

export async function getConversation(
  sessionId: string,
  userId: string,
  teamId?: string,
): Promise<AgentConversation | null> {
  const scope = withTeamScope({ sessionId, userId }, teamId)
  const conversation = await agentConversations().findOne(scope)

  if (conversation?.teamId && !(await getTeamMembership(userId, conversation.teamId))) return null

  return withLinks(conversation)
}

export async function getConversationBySessionId(
  sessionId: string,
): Promise<AgentConversation | null> {
  return readPrepared(`conversation:${sessionId}`, async () =>
    withLinks(await agentConversations().findOne({ sessionId })),
  )
}

export async function setConversationPreviewContext(
  sessionId: string,
  teamId: string,
  context: ConversationPreviewContext,
): Promise<void> {
  await agentConversations().updateOne(
    { sessionId, teamId },
    {
      $set: { claudeCodePreviewContext: context },
      $inc: { claudeCodePreviewGeneration: 1 },
    },
  )
}

export async function updateConversationCredentialAccess(
  sessionId: string,
  userId: string,
  teamId: string | undefined,
  credentialAccess: AgentCredentialAccess,
): Promise<AgentConversation | null> {
  const result = await agentConversations().findOneAndUpdate(
    withTeamScope({ sessionId, userId, botTopicOf: { $exists: false } }, teamId),
    {
      $set: {
        credentialAccess,
        lastActiveAt: new Date(),
        ...(teamId ? { teamId } : {}),
      },
    },
    { returnDocument: 'after' },
  )

  if (result) {
    recordAgentEvent({
      conversationId: sessionId,
      event: 'credentials.updated',
      userId,
      data: { ...credentialAccess },
    })
  }

  return result
}

export async function getConversationMessages(
  sessionId: string,
  userId: string,
  options?: { tail?: number; beforeIndex?: number },
): Promise<AgentMessage[]> {
  const filter: Record<string, unknown> = { sessionId, userId }

  if (options?.beforeIndex !== undefined) {
    filter.index = { $lt: options.beforeIndex }
  }
  if (options?.tail !== undefined) {
    // Last N of the (filtered) range: sort desc, limit, then restore order.
    const docs = await agentMessages()
      .find(filter)
      .sort({ index: -1 })
      .limit(options.tail)
      .toArray()

    return docs.toReversed().map(withoutStoredInstructions)
  }

  const docs = await agentMessages().find(filter).sort({ index: 1 }).toArray()

  return docs.map(withoutStoredInstructions)
}

/** Set or clear (rating null) the viewer's feedback on a message. Message docs
 *  are keyed by the conversation owner's userId, not the voter's. */
export async function setMessageFeedback(args: {
  sessionId: string
  ownerUserId: string
  messageId: string
  rating: 'up' | 'down' | null
  comment?: string
  voterUserId: string
}): Promise<boolean> {
  const filter = {
    sessionId: args.sessionId,
    userId: args.ownerUserId,
    messageId: args.messageId,
  }
  // Field-level $set so the vote click and the later comment submit compose:
  // a rating-only write must not wipe a comment that already landed.
  const result = await agentMessages().updateOne(
    filter,
    args.rating === null
      ? { $unset: { feedback: '' } }
      : {
          $set: {
            'feedback.rating': args.rating,
            'feedback.userId': args.voterUserId,
            'feedback.updatedAt': new Date(),
            ...(args.comment ? { 'feedback.comment': await redacted(args.comment) } : {}),
          },
        },
  )

  return result.matchedCount > 0
}

/**
 * A conversation the viewer can read under its stored grants and current team membership.
 */
export async function getReadableConversation(
  sessionId: string,
  viewerUserId: string,
  teamId?: string,
): Promise<AgentConversation | null> {
  const conversation = await agentConversations().findOne(
    readableConversationScope({ sessionId }, viewerUserId, teamId),
  )

  if (conversation?.teamId && !(await getTeamMembership(viewerUserId, conversation.teamId)))
    return null

  return withLinks(conversation)
}

/** The session's newest assistant message, read alone: a long transcript runs to hundreds of MB. */
export async function getLatestAssistantMessage(
  sessionId: string,
  userId: string,
): Promise<AgentMessage | null> {
  return await agentMessages().findOne(
    { sessionId, userId, role: 'assistant' },
    { sort: { index: -1 } },
  )
}

export async function getConversationWithMessages(
  sessionId: string,
  viewerUserId: string,
  teamId?: string,
  options?: { tail?: number },
): Promise<{ conversation: AgentConversation; messages: AgentMessage[] } | null> {
  const conversation = await getReadableConversation(sessionId, viewerUserId, teamId)

  if (!conversation) return null
  // `tail: 0` asks for none; Mongo would read `limit(0)` as no limit.
  const messages =
    options?.tail === 0
      ? []
      : await getConversationMessages(sessionId, conversation.userId, { tail: options?.tail })

  return {
    conversation,
    messages:
      viewerUserId === conversation.userId ? messages : messages.map(withoutPersonalRecallNotice),
  }
}
