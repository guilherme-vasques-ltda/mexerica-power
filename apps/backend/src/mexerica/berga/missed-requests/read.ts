import { createHash } from 'node:crypto'

import { postText } from '@/lib/agent/db/channels'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { hasActiveAgentRunForSession } from '@/lib/agent/run-admission'
import { stoppedSince } from '@/lib/agent/session-stopped'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { getTeamMembership } from '@/lib/identity'
import { privateChatFilter } from '@/mexerica/one-to-one-chat'
import { observerMayReach, reservedViewFor } from '@/mexerica/reserved-bots/boundary'

import { missingNamedPart } from './detect'

import type { BriefScope } from '../brief-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const DAY = 24 * 60 * 60 * 1000

export const REVIEW_DAYS = 7
const BOT_REPLIES = 5
const ROOM_LIMIT = 20

export type MissedRequest = {
  id: string
  conversationId: string
  quote: string
  missing: string
}

const privateRoom = (scope: BriefScope) => ({
  ...privateChatFilter(scope.userId),
  teamId: scope.teamId,
  externalBotDirectLink: { $exists: false },
  externalBotPrivateRoom: { $exists: false },
  participantIds: { $not: { $elemMatch: { $ne: scope.userId } } },
})

const availableBot = (room: AgentConversation, scope: BriefScope) =>
  agentConversations().findOne(
    {
      teamId: scope.teamId,
      userId: scope.userId,
      sessionId: room.agentSessionIds?.[0],
      kind: { $ne: 'channel' },
      avatar: { $exists: true },
      archivedAt: { $exists: false },
      reservedFromBots: { $ne: true },
      'inputRequests.0': { $exists: false },
    },
    { projection: { sessionId: 1 } },
  )

const since = (now: Date) => new Date(now.getTime() - REVIEW_DAYS * DAY)

function attributedReply(message: AgentMessage, botId: string, requestId: string) {
  const metadata = parseMessageMetadata(message.metadata)

  return (
    metadata?.source === 'agent.thread' &&
    metadata.sender.type === 'agent' &&
    metadata.sender.id === botId &&
    metadata.sourceSessionId === botId &&
    !metadata.cliTokenId &&
    !metadata.guest &&
    !metadata.initiative &&
    !metadata.requestId &&
    !metadata.createdTriggers?.length &&
    !message.moderationRemovedAt &&
    !message.textRemovedAt &&
    (!metadata.replyTo?.id || metadata.replyTo.id === requestId)
  )
}

function latestRequest(docs: AgentMessage[], scope: BriefScope, botId: string, now: Date) {
  const index = docs.findIndex(({ metadata }) => metadata?.sender?.type !== 'agent')
  const request = docs[index]
  const metadata = parseMessageMetadata(request?.metadata)

  if (
    index < 1 ||
    !request?.messageId ||
    request.signedInPostId !== request.messageId ||
    request.createdAt < since(now) ||
    request.textRemovedAt ||
    request.moderationRemovedAt ||
    metadata?.source !== 'nuphos' ||
    metadata.sender.type !== 'user' ||
    metadata.sender.id !== scope.userId ||
    metadata.sender.removed ||
    metadata.replyTo ||
    metadata.requestId ||
    metadata.cliTokenId ||
    metadata.unattested
  )
    return
  const replies = docs.slice(0, index)

  if (replies.some((reply) => !attributedReply(reply, botId, request.messageId))) return

  return { request, replies }
}

async function eligible(room: AgentConversation, scope: BriefScope, now: Date) {
  if (!(await observerMayReach('', room.sessionId))) return
  const bot = await availableBot(room, scope)

  if (!bot) return
  const docs = await agentMessages()
    .find({ sessionId: room.sessionId, userId: scope.userId })
    .sort({ index: -1 })
    .limit(BOT_REPLIES + 1)
    .toArray()
  const last = latestRequest(docs, scope, bot.sessionId, now)

  if (!last) return
  const quote = postText(last.request.parts)
  const missing = missingNamedPart(
    quote,
    last.replies.map((reply) => postText(reply.parts)),
  )

  if (!missing) return
  // The room and tail may have changed while the scan was reading.
  const [current, newest] = await Promise.all([
    agentConversations().findOne({ ...privateRoom(scope), sessionId: room.sessionId }),
    agentMessages().findOne(
      { sessionId: room.sessionId, userId: scope.userId },
      { sort: { index: -1 }, projection: { messageId: 1, updatedAt: 1 } },
    ),
  ])

  if (
    !current ||
    current.agentSessionIds?.length !== 1 ||
    current.agentSessionIds[0] !== bot.sessionId ||
    newest?.messageId !== docs[0]?.messageId ||
    newest?.updatedAt?.getTime() !== docs[0]?.updatedAt?.getTime() ||
    current.transcriptUpdatedAt?.getTime() !== room.transcriptUpdatedAt?.getTime() ||
    !(await observerMayReach('', room.sessionId)) ||
    !(await availableBot(current, scope)) ||
    (await hasActiveAgentRunForSession(scope.userId, bot.sessionId)) ||
    (await stoppedSince(scope.userId, bot.sessionId, last.request.createdAt.getTime())) ||
    (await agentTokenUsage().findOne(
      {
        ...scope,
        sessionId: bot.sessionId,
        finishReason: 'cancelled',
        createdAt: { $gte: last.request.createdAt },
      },
      { projection: { _id: 1 } },
    ))
  )
    return

  return {
    id: createHash('sha256')
      .update(JSON.stringify([scope.teamId, scope.userId, room.sessionId, last.request.messageId]))
      .digest('hex'),
    conversationId: room.sessionId,
    quote,
    missing,
  }
}

export async function readMissedRequests(scope: BriefScope, now: Date, conversationId?: string) {
  if (!(await getTeamMembership(scope.userId, scope.teamId))) return []
  const { roots, hide } = await reservedViewFor(scope.teamId, '')
  const hidden = [...roots, ...hide]
  const rooms = await agentConversations()
    .find({
      ...privateRoom(scope),
      lastActiveAt: { $gte: since(now) },
      sessionId: { $nin: hidden, ...(conversationId ? { $eq: conversationId } : {}) },
      agentSessionIds: { $size: 1 },
    })
    .sort({ lastActiveAt: -1 })
    .limit(conversationId ? 1 : ROOM_LIMIT)
    .toArray()

  return (await Promise.all(rooms.map((room) => eligible(room, scope, now)))).filter(
    (item): item is MissedRequest => item !== undefined,
  )
}
