import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { redactSecrets } from '@/lib/secrets/scan'
import { heldByVoice } from '@/mexerica/voice/relay/origin'

import {
  privateTopicRoom,
  readRelayQuestion,
  relayPair,
  relayQuestionFilter,
  relayQuestionOpen,
  relayRoom,
  relayText,
} from './relay-authorization'
import { topicAnswerId, topicRelayId } from './relay-types'
import { getBotTopicRoot, isBotTopicRoot } from './root'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { BotTopicRelay } from './relay-types'

export const RELAY_LIMIT = 600
const refused = () => new Error('Private topic relay unavailable.')

export async function relayActor(ctx: PreviewToolContext) {
  const { userId, teamId, sessionId } = ctx

  return agentConversations().findOne({ sessionId, userId, teamId })
}

export async function liveRelayActor(ctx: PreviewToolContext) {
  const { userId, teamId, sessionId, turnKey, turnOrigin } = ctx

  if (
    !turnKey ||
    ctx.callerTurnKey !== turnKey ||
    ctx.callerTurnOrigin !== turnOrigin ||
    (turnOrigin !== 'user' && turnOrigin !== 'trigger') ||
    (ctx.conversationOwnerUserId ?? userId) !== userId ||
    ctx.slackThread ||
    ctx.bergaRole === 'leader'
  )
    throw refused()
  const [actor, run, member, held] = await Promise.all([
    relayActor(ctx),
    activeRunForSession(userId, sessionId),
    getTeamMembership(userId, teamId),
    heldByVoice(sessionId),
  ])
  const turn = actor?.claudeCodePreviewContext

  if (
    !actor ||
    !run ||
    run.actorUserId !== userId ||
    !member ||
    held ||
    turn?.activeTurnKey !== turnKey ||
    turn.activeTurnOrigin !== turnOrigin ||
    turn.activeScheduledTriggerId ||
    actor.botTopicRelayStop?.turnKey === turnKey
  )
    throw refused()
  const channels = await liveChannels(userId, run)

  if (!channels || channels.length > 1 || (turnOrigin === 'trigger' && channels.length !== 1))
    throw refused()

  return { actor, channel: channels[0] }
}

async function checkedText(value: string) {
  const text = value.trim()

  if (!text || text.length > RELAY_LIMIT || (await redactSecrets(text)).matches.length)
    throw refused()

  return text
}

function relayMetadata(
  source: AgentConversation,
  botTopicRelay: BotTopicRelay,
  sentAt = new Date(),
): MessageMetadata {
  return {
    version: 1,
    sender: {
      type: 'agent',
      id: source.sessionId,
      displayName: source.title.trim().slice(0, 100) || 'Mexerica',
    },
    source: 'agent.thread',
    sourceSessionId: source.sessionId,
    sentAt: sentAt.toISOString(),
    botTopicRelay,
  }
}

async function deliver(
  ctx: PreviewToolContext,
  target: AgentConversation,
  messageId: string,
  text: string,
  metadata: MessageMetadata,
) {
  if (await heldByVoice(target.sessionId)) throw refused()
  const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
  const { status, run } = await startConversationTurn(
    {
      userId: ctx.userId,
      teamId: ctx.teamId,
      locale: ctx.locale,
      targetSessionId: target.sessionId,
      messageId,
    },
    target,
    text,
    'agent.thread',
    metadata,
  )

  void run.catch(() => logEvent('warn', 'agent.bot_topic.relay_turn_failed'))

  return status
}

export async function sendBotTopicNote(
  ctx: PreviewToolContext,
  requestKey: string,
  kind: 'result' | 'question',
  value: string,
) {
  const sentAt = new Date()
  const text = await checkedText(value)
  const { actor, channel } = await liveRelayActor(ctx)
  const pair = channel === undefined && (await relayPair(actor))

  if (!pair) throw refused()
  const { root, room } = pair
  const id = topicRelayId('outbound', ctx.sessionId, requestKey)
  const metadata = relayMetadata(
    actor,
    kind === 'question' ? { kind, questionId: id } : { kind },
    sentAt,
  )
  const { appendConversationMessages } = await import('@/lib/agent/db/transcript-autonomous')
  const appended = await appendConversationMessages({
    sessionId: room.sessionId,
    userId: ctx.userId,
    teamId: ctx.teamId,
    requireConversation: { ...privateTopicRoom(root), sessionId: room.sessionId },
    messages: [{ id, role: 'user', parts: [{ type: 'text', text }], metadata }],
  })
  const row =
    appended &&
    (await agentMessages().findOne({
      sessionId: room.sessionId,
      userId: ctx.userId,
      messageId: id,
    }))

  if (
    !row ||
    row.metadata?.sourceSessionId !== ctx.sessionId ||
    row.metadata.botTopicRelay?.kind !== kind ||
    relayText(row) !== text
  )
    throw refused()
  if (kind === 'result') return { status: 'posted' as const }

  const question = await readRelayQuestion(room, id)
  const latest = await relayPair(pair.topic)

  if (!question?.metadata || !latest || !relayQuestionOpen(question, latest))
    return { status: 'cancelled' as const, questionId: id }
  if (question.topicRelayState?.answer) return { status: 'answering' as const, questionId: id }

  return { status: await deliver(ctx, root, id, text, question.metadata), questionId: id }
}

export async function answerBotTopicQuestion(
  ctx: PreviewToolContext,
  questionId: string,
  value: string,
) {
  const text = await checkedText(value)
  const { actor, channel } = await liveRelayActor(ctx)

  if (!isBotTopicRoot(actor, ctx)) throw refused()
  const room = await relayRoom(actor)

  if (!room || (channel && channel !== room.sessionId)) throw refused()

  return await answerInRoom(ctx, actor, room, questionId, text)
}

export async function replyToBotTopicQuestion(
  channel: AgentConversation,
  userId: string,
  messageId: string,
  value: string,
  locale: string,
) {
  const { teamId } = channel
  const botId = channel.agentSessionIds?.length === 1 && channel.agentSessionIds[0]

  if (!teamId || !botId || channel.userId !== userId || channel.group) return false
  const post = await agentMessages().findOne(
    {
      sessionId: channel.sessionId,
      userId,
      messageId,
      'metadata.botTopicRelay.kind': 'question',
    },
    { projection: { messageId: 1 } },
  )

  if (!post) return false
  const ctx = { userId, teamId, sessionId: botId, locale }
  const bot = await getBotTopicRoot(botId, ctx, false)
  const room = bot && (await relayRoom(bot, false))

  if (!bot || room?.sessionId !== channel.sessionId)
    throw new AppError(
      409,
      'bot_topic_unavailable',
      'This private question is no longer available.',
    )
  try {
    await answerInRoom(ctx, bot, room, post.messageId, await checkedText(value), false)
  } catch {
    throw new AppError(409, 'bot_topic_unavailable', 'This private question could not be answered.')
  }

  return true
}

async function answerInRoom(
  ctx: PreviewToolContext,
  actor: AgentConversation,
  room: AgentConversation,
  questionId: string,
  text: string,
  liveRoot = true,
) {
  const question = await readRelayQuestion(room, questionId)
  const topicId = question?.metadata?.sourceSessionId
  const topic =
    topicId &&
    (await agentConversations().findOne({
      sessionId: topicId,
      userId: ctx.userId,
      teamId: ctx.teamId,
      botTopicOf: actor.sessionId,
    }))
  const pair = topic && (await relayPair(topic, liveRoot))

  if (
    !question ||
    !pair ||
    !relayQuestionOpen(question, pair) ||
    pair.room.sessionId !== room.sessionId ||
    question.metadata?.sender.id !== pair.topic.sessionId
  )
    throw refused()
  const reserved = await agentMessages().updateOne(
    {
      ...relayQuestionFilter(room, questionId),
      'metadata.sourceSessionId': pair.topic.sessionId,
      'topicRelayState.cancelled': { $ne: true },
      $or: [{ 'topicRelayState.answer': { $exists: false } }, { 'topicRelayState.answer': text }],
    },
    { $set: { 'topicRelayState.answer': text } },
  )

  if (!reserved.matchedCount) throw refused()

  return {
    status: await deliver(
      ctx,
      pair.topic,
      topicAnswerId(questionId),
      text,
      relayMetadata(actor, { kind: 'answer', questionId }),
    ),
  }
}

export async function cancelBotTopicQuestion(ctx: PreviewToolContext, questionId: string) {
  const { actor, channel } = await liveRelayActor(ctx)
  const pair = channel === undefined && (await relayPair(actor))

  if (!pair) throw refused()
  const question = await agentMessages().updateOne(
    { ...relayQuestionFilter(pair.room, questionId), 'metadata.sourceSessionId': ctx.sessionId },
    { $set: { 'topicRelayState.cancelled': true } },
  )

  if (!question.matchedCount) throw refused()

  return { status: 'cancelled' as const }
}

export async function cancelBotTopicRelays(topic: AgentConversation) {
  if (!topic.teamId || !topic.botTopicOf) return
  const at = new Date()
  const turnKey = topic.claudeCodePreviewContext?.activeTurnKey

  await agentConversations().updateOne(
    {
      userId: topic.userId,
      teamId: topic.teamId,
      sessionId: topic.sessionId,
      botTopicOf: topic.botTopicOf,
      'botTopicRelayStop.at': { $not: { $gte: at } },
    },
    { $set: { botTopicRelayStop: { at, ...(turnKey ? { turnKey } : {}) } } },
  )
}
