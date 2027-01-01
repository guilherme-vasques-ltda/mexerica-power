import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { redactSecrets } from '@/lib/secrets/scan'
import { passChrome } from '@/mexerica/chrome-extension/model-lock'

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
import { isBotTopicRoot } from './root'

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
  const [actor, run, member] = await Promise.all([
    relayActor(ctx),
    activeRunForSession(userId, sessionId),
    getTeamMembership(userId, teamId),
  ])
  const turn = actor?.claudeCodePreviewContext

  if (
    !actor ||
    !run ||
    run.actorUserId !== userId ||
    !member ||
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

export async function checkedRelayText(value: string) {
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
  const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
  const { askMark } = await import('@/mexerica/chrome-extension/asker')
  const { userId, teamId, locale } = ctx
  const { status, run } = await startConversationTurn(
    { userId, teamId, locale, targetSessionId: target.sessionId, messageId },
    target,
    text,
    'agent.thread',
    { ...metadata, ...(await askMark(ctx)) },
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
  const text = await checkedRelayText(value)
  const { actor, channel } = await liveRelayActor(ctx)
  const pair = channel === undefined && (await relayPair(actor))

  if (!pair) throw refused()
  const { root, room } = pair
  const id = topicRelayId('outbound', ctx.sessionId, requestKey)
  const { askMark } = await import('@/mexerica/chrome-extension/asker')
  const metadata = {
    ...relayMetadata(actor, kind === 'question' ? { kind, questionId: id } : { kind }, sentAt),
    ...(await askMark(ctx)),
  }
  const { appendConversationMessages } = await import('@/lib/agent/db/transcript-autonomous')

  await passChrome(room.sessionId, [ctx.sessionId])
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
  const text = await checkedRelayText(value)
  const { actor, channel } = await liveRelayActor(ctx)

  if (!isBotTopicRoot(actor, ctx)) throw refused()
  const room = await relayRoom(actor)

  if (!room || (channel && channel !== room.sessionId)) throw refused()

  return await answerInRoom(ctx, actor, room, questionId, text)
}

export async function answerInRoom(
  ctx: PreviewToolContext,
  actor: AgentConversation,
  room: AgentConversation,
  questionId: string,
  text: string,
  ownerReply?: { id: string; persist: () => Promise<MessageMetadata | undefined> },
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
  const pair = topic && (await relayPair(topic, !ownerReply))
  const state = question?.topicRelayState

  if (
    !question ||
    !pair ||
    !relayQuestionOpen(question, pair) ||
    pair.room.sessionId !== room.sessionId ||
    question.metadata?.sender.id !== pair.topic.sessionId ||
    (state?.answer !== undefined &&
      (state.answer !== text || state.answerPostId !== ownerReply?.id))
  )
    throw refused()
  const metadata = relayMetadata(actor, { kind: 'answer', questionId })

  if (ownerReply) {
    const post = await ownerReply.persist()

    if (!post) throw refused()
    metadata.sender = { type: 'user', id: post.sender.id, displayName: post.sender.displayName }
    metadata.sentAt = post.sentAt
  }
  const missing = { $exists: false } as const
  const answer = {
    'topicRelayState.answer': text,
    ...(ownerReply && { 'topicRelayState.answerPostId': ownerReply.id }),
  }
  const reserved = await agentMessages().updateOne(
    {
      ...relayQuestionFilter(room, questionId),
      'metadata.sourceSessionId': pair.topic.sessionId,
      'topicRelayState.cancelled': { $ne: true },
      $or: [
        { 'topicRelayState.answer': missing, 'topicRelayState.answerPostId': missing },
        {
          'topicRelayState.answer': text,
          'topicRelayState.answerPostId': ownerReply?.id ?? missing,
        },
      ],
    },
    { $set: answer },
  )

  if (!reserved.matchedCount) throw refused()

  const status = await deliver(ctx, pair.topic, topicAnswerId(questionId), text, metadata)

  return { status }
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
