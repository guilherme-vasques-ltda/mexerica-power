import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { isOpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import { getTeamMembership } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { heldByVoice } from '@/mexerica/voice/relay/origin'

import { resolveBotTopicRoot } from './root'
import { topicAnswerId } from './relay-types'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

export type RelayQuestion = AgentMessage & {
  topicRelayState?: { cancelled?: true; answer?: string }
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

export async function relayRoom(bot: AgentConversation & { teamId: string }) {
  if (!supportsTopicRelay(bot.agentRuntime)) return null
  const sessionId = await ownerBotChat(bot.sessionId, bot.userId)

  return sessionId ? agentConversations().findOne({ sessionId, ...privateTopicRoom(bot) }) : null
}

export function supportsTopicRelay(runtime: string | undefined) {
  return isOpenAbProvider(runtime) && runtime !== 'mexerica-engine'
}

export async function relayPair(topic: AgentConversation) {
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

  if (!current || !supportsTopicRelay(current.agentRuntime)) return null
  topic = current
  const bot = await resolveBotTopicRoot(topic)

  if (!bot?.teamId || bot.teamId !== topic.teamId || bot.userId !== topic.userId) return null
  const root = { ...bot, teamId: bot.teamId }
  const room = await relayRoom(root)

  if (!room) return null
  const links = await externalLinks([topic.sessionId, bot.sessionId, room.sessionId])

  return internal(room, root.teamId, links) &&
    internal(topic, root.teamId, links) &&
    internal(bot, root.teamId, links) &&
    !topic.participantIds?.some((id) => id !== topic.userId) &&
    !topic.parentSessionId &&
    !topic.delegation &&
    !topic.originChannelIds?.length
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

  if (
    !note ||
    note.kind === 'result' ||
    !from ||
    metadata.sender.id !== from ||
    metadata.source !== 'agent.thread' ||
    metadata.sender.type !== 'agent'
  )
    return false
  try {
    const topic =
      note.kind === 'answer'
        ? target
        : await agentConversations().findOne({
            sessionId: from,
            userId: target.userId,
            teamId: target.teamId,
          })
    const pair = topic && (await relayPair(topic))

    if (!pair) return false
    const [record, voiceHeld, member] = await Promise.all([
      readRelayQuestion(pair.room, note.questionId),
      heldByVoice(target.sessionId),
      getTeamMembership(pair.root.userId, pair.root.teamId),
    ])

    if (
      voiceHeld ||
      !member ||
      !record ||
      record.metadata?.sourceSessionId !== pair.topic.sessionId ||
      record.metadata.sender.id !== pair.topic.sessionId ||
      !relayQuestionOpen(record, pair)
    )
      return false

    return note.kind === 'question'
      ? target.sessionId === pair.root.sessionId &&
          note.questionId === messageId &&
          !record.topicRelayState?.answer &&
          relayText(record) === text
      : from === pair.root.sessionId &&
          topicAnswerId(note.questionId) === messageId &&
          record.topicRelayState?.answer === text
  } catch {
    return false
  }
}
