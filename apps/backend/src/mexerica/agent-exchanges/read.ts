import { agentMessages } from '@/lib/agent/db'
import { getReadableConversation } from '@/lib/agent/db/conversations'
import { hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { canSeeProject } from '@/mexerica/projects/access'
import { mongoProjectStore } from '@/mexerica/projects/store'

import { collectExchange, sentIds } from './collect'

import type { ExchangeEntry, ExchangeSide } from './collect'

export type ExchangeScope = { userId: string; teamId: string }

export type AgentExchange = {
  conversations: { sessionId: string; title: string }[]
  entries: ExchangeEntry[]
}

const LIMIT = 200
/** Only a recent message can still be waiting for its turn. */
const RECENT = 20

/** Asked on every read: the person's own conversation, in this team, that they can still open. */
async function ownConversation(sessionId: string, { userId, teamId }: ExchangeScope) {
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (
    !conversation ||
    conversation.userId !== userId ||
    conversation.teamId !== teamId ||
    conversation.botTopicOf
  )
    return null
  const projectId = conversation.mexericaProjectId

  if (projectId) {
    const project = await mongoProjectStore.get(teamId, projectId)

    if (!project || !canSeeProject(project, userId)) return null
  }

  return conversation
}

async function side(sessionId: string, peer: string, userId: string): Promise<ExchangeSide> {
  const [received, sent] = await Promise.all([
    agentMessages()
      .find({
        sessionId,
        userId,
        role: 'user',
        'metadata.source': 'agent.thread',
        'metadata.sourceSessionId': peer,
      })
      .sort({ index: -1 })
      .limit(LIMIT)
      .toArray(),
    agentMessages()
      .find({
        sessionId,
        userId,
        role: 'assistant',
        $or: [
          { 'parts.input.threadId': peer },
          { 'parts.toolName': 'create_thread' },
          { 'parts.type': 'tool-create_thread' },
        ],
      })
      .sort({ index: -1 })
      .limit(LIMIT)
      .toArray(),
  ])

  const queued = await Promise.all(
    received
      .slice(0, RECENT)
      .map(async ({ messageId }) =>
        (await hasPendingUserMessage(userId, sessionId, messageId)) ? [messageId] : [],
      ),
  )

  return { sessionId, received, sent, undelivered: new Set(), waiting: new Set(queued.flat()) }
}

async function withProof(from: ExchangeSide, to: ExchangeSide, userId: string) {
  const ids = sentIds(from, to)

  if (ids.length === 0) return from
  const notices = await agentMessages()
    .find(
      { sessionId: from.sessionId, userId, 'metadata.mexericaUndeliveredId': { $in: ids } },
      { projection: { 'metadata.mexericaUndeliveredId': 1 } },
    )
    .toArray()

  return {
    ...from,
    undelivered: new Set(notices.map((n) => n.metadata?.mexericaUndeliveredId ?? '')),
  }
}

/** Null when either side is out of reach, without saying which one or whether it exists. */
export async function readAgentExchange(
  scope: ExchangeScope,
  sessionId: string,
  peerId: string,
): Promise<AgentExchange | null> {
  if (sessionId === peerId) return null
  const conversations = await Promise.all([
    ownConversation(sessionId, scope),
    ownConversation(peerId, scope),
  ])
  const [one, other] = conversations

  if (!one || !other) return null
  const [mine, theirs] = await Promise.all([
    side(sessionId, peerId, scope.userId),
    side(peerId, sessionId, scope.userId),
  ])
  const [first, second] = await Promise.all([
    withProof(mine, theirs, scope.userId),
    withProof(theirs, mine, scope.userId),
  ])

  return {
    conversations: [one, other].map((c) => ({ sessionId: c.sessionId, title: c.title ?? '' })),
    entries: collectExchange(first, second),
  }
}
