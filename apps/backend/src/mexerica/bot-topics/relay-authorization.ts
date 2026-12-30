import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { getTeamMembership } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import { resolveBotTopicRoot, supportsTopicRuntime } from './root'
import { topicAnswerId } from './relay-types'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

export type RelayQuestion = AgentMessage & {
  topicRelayState?: { cancelled?: true; answer?: string; answerPostId?: string }
}

export function privateTopicRoom(bot: AgentConversation & { teamId: string }) {
  return {
    userId: bot.userId,
    teamId: bot.teamId,
    kind: 'channel' as const,
    group: { $ne: true as const },
    agentSessionIds: [bot.sessionId],
    generalAccess: 'none' as const,
    archivedAt: { $exists: false },
    external: { $exists: false },
    'guestAgentIds.0': { $exists: false },
    participantIds: { $not: { $elemMatch: { $ne: bot.userId } } },
  }
}

export async function relayRoom(bot: AgentConversation & { teamId: string }, live = true) {
  if (live && !(await supportsTopicRuntime(bot))) return null
  const sessionId = await ownerBotChat(bot.sessionId, bot.userId)

  return sessionId ? agentConversations().findOne({ sessionId, ...privateTopicRoom(bot) }) : null
}

export function privateRelayTopic(topic: AgentConversation, teamId: string, links: Set<string>) {
  return (
    internal(topic, teamId, links) &&
    !topic.participantIds?.some((id) => id !== topic.userId) &&
    !topic.parentSessionId &&
    !topic.delegation &&
    !topic.originChannelIds?.length
  )
}

export async function relayPair(topic: AgentConversation, liveRoot = true) {
  if (!topic.botTopicOf || !topic.teamId || topic.generalAccess !== 'none' || topic.kind)
    return null
  const current = await agentConversations().findOne({
    sessionId: topic.sessionId,
    userId: topic.userId,
    teamId: topic.teamId,
    botTopicOf: topic.botTopicOf,
    generalAccess: 'none',
    kind: { $exists: false },
  })

  if (!current || !(await supportsTopicRuntime(current))) return null
  topic = current
  const bot = await resolveBotTopicRoot(topic, liveRoot)

  if (!bot?.teamId || bot.teamId !== topic.teamId || bot.userId !== topic.userId) return null
  const root = { ...bot, teamId: bot.teamId }
  const room = await relayRoom(root, liveRoot)

  if (!room) return null
  const links = await externalLinks([topic.sessionId, bot.sessionId, room.sessionId])

  return internal(room, root.teamId, links) &&
    internal(bot, root.teamId, links) &&
    privateRelayTopic(topic, root.teamId, links)
    ? { root, room, topic }
    : null
}

export const relayQuestionFilter = (room: AgentConversation, questionId: string) => ({
  sessionId: room.sessionId,
  userId: room.userId,
  messageId: questionId,
  'metadata.source': 'agent.thread',
  'metadata.sender.type': 'agent',
  'metadata.botTopicRelay.kind': 'question',
  'metadata.botTopicRelay.questionId': questionId,
})

export function readRelayQuestion(room: AgentConversation, questionId: string) {
  return agentMessages().findOne<RelayQuestion>(relayQuestionFilter(room, questionId))
}

export function relayText(row: AgentMessage | null) {
  const part = row?.parts.length === 1 ? row.parts[0] : undefined

  if (!part || typeof part !== 'object') return
  const item = part as { type?: unknown; text?: unknown }

  return item.type === 'text' && typeof item.text === 'string' ? item.text : undefined
}

export async function readOwnerTopicReply(
  room: AgentConversation,
  messageId: string,
  questionId: string,
  text: string,
) {
  const post = await agentMessages().findOne({
    sessionId: room.sessionId,
    userId: room.userId,
    messageId,
    role: 'user',
    'metadata.source': 'nuphos',
    'metadata.sender.type': 'user',
    'metadata.sender.id': room.userId,
    'metadata.sender.onBehalfOf': { $exists: false },
    'metadata.cliTokenId': { $exists: false },
    'metadata.replyTo.id': questionId,
  })

  return post?.metadata && relayText(post) === text ? post.metadata : undefined
}

export function relayQuestionOpen(
  row: RelayQuestion,
  pair: NonNullable<Awaited<ReturnType<typeof relayPair>>>,
) {
  const askedAt = Date.parse(row.metadata?.sentAt ?? '')

  return (
    Number.isFinite(askedAt) &&
    !row.topicRelayState?.cancelled &&
    (!pair.topic.botTopicRelayStop || pair.topic.botTopicRelayStop.at.getTime() < askedAt) &&
    ![pair.topic, pair.root, pair.room].some(
      (conversation) =>
        conversation.archiveRestoredAt && conversation.archiveRestoredAt.getTime() >= askedAt,
    )
  )
}

export async function mayDeliverBotTopicRelay(
  target: AgentConversation,
  metadata: MessageMetadata | undefined,
  messageId: string,
  text: string,
): Promise<boolean> {
  if (!metadata) return false
  const note = metadata.botTopicRelay
  const from = metadata.sourceSessionId

  if (!note || note.kind === 'result' || !from || metadata.source !== 'agent.thread') return false
  try {
    const topic =
      note.kind === 'answer'
        ? target
        : await agentConversations().findOne({
            sessionId: from,
            userId: target.userId,
            teamId: target.teamId,
          })
    const pair = topic && (await relayPair(topic, note.kind !== 'answer'))

    if (!pair) return false
    const [record, member] = await Promise.all([
      readRelayQuestion(pair.room, note.questionId),
      getTeamMembership(pair.root.userId, pair.root.teamId),
    ])

    if (
      !member ||
      !record ||
      record.metadata?.sourceSessionId !== pair.topic.sessionId ||
      record.metadata.sender.id !== pair.topic.sessionId ||
      !relayQuestionOpen(record, pair)
    )
      return false

    if (note.kind === 'question')
      return (
        metadata.sender.type === 'agent' &&
        metadata.sender.id === from &&
        target.sessionId === pair.root.sessionId &&
        note.questionId === messageId &&
        !record.topicRelayState?.answer &&
        relayText(record) === text
      )

    if (
      from !== pair.root.sessionId ||
      topicAnswerId(note.questionId) !== messageId ||
      record.topicRelayState?.answer !== text
    )
      return false
    const postId = record.topicRelayState.answerPostId

    if (postId === undefined) return metadata.sender.type === 'agent' && metadata.sender.id === from
    if (metadata.sender.type !== 'user' || metadata.sender.id !== pair.room.userId) return false
    const post = await readOwnerTopicReply(pair.room, postId, note.questionId, text)

    return (
      post?.sender.displayName === metadata.sender.displayName && post.sentAt === metadata.sentAt
    )
  } catch {
    return false
  }
}
