// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations } from '@/lib/agent/db/shared'
import { resolveForNewSession } from '@/lib/agent/memory-slots/session-stamp'
import { logError } from '@/lib/observability'

import type { SkybergaChat } from './chat-marker'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

const DUPLICATE_KEY = 11000

type Runtime = { agentRuntime: OpenAbProvider; runtimeId?: string; runtimeLabel?: string }
type Deps = { resolveRuntime: (teamId: string, userId: string) => Promise<Runtime> }

const live: Deps = {
  resolveRuntime: async (teamId, userId) => {
    const { resolveNewConversationRuntime } =
      await import('@/lib/claude-code-preview/conversation-chat-route')

    return resolveNewConversationRuntime(teamId, userId)
  },
}

/** One chat per person, team and computer: the index settles two first opens at once. */
export async function setupSkybergaChatIndex(): Promise<void> {
  try {
    await agentConversations().createIndex(
      { teamId: 1, userId: 1, 'skybergaChat.deviceId': 1 },
      {
        name: 'skyberga_chat_unique',
        unique: true,
        partialFilterExpression: { 'skybergaChat.deviceId': { $exists: true } },
      },
    )
  } catch (error) {
    logError('mexerica.skyberga.chat_index_failed', error)
  }
}

const find = ({ userId, teamId, deviceId }: SkybergaChat) =>
  agentConversations().findOne(
    { teamId, userId, 'skybergaChat.deviceId': deviceId },
    { projection: { sessionId: 1 }, sort: { createdAt: 1 } },
  )

export function newSkybergaChat(
  { userId, teamId, deviceId }: SkybergaChat,
  locale: string,
  { agentRuntime, runtimeId, runtimeLabel }: Runtime,
): AgentConversation {
  const now = new Date()

  return {
    sessionId: randomUUID(),
    userId,
    teamId,
    skybergaChat: { deviceId },
    title: 'Skyberga',
    titleManuallySet: true,
    firstMessage: '',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    memoryProvider: resolveForNewSession({ teamId }).providerId,
    generalAccess: 'none',
    // The computer it is open on and nothing else: with no card, it reaches no account by itself.
    credentialAccess: { ...noConversationCredentials(userId), deviceIds: [deviceId] },
    agentRuntime,
    ...(runtimeId ? { runtimeId, ...(runtimeLabel ? { runtimeLabel } : {}) } : {}),
    // Quick answers on the AI the person already uses. An agent without this level keeps its own.
    initialSessionConfig: { effort: 'low' },
    metadata: { locale, source: 'app' },
  }
}

/** The person's Skyberga chat on this computer, created the first time. Access is the route's to check. */
export async function openSkybergaChat(
  scope: SkybergaChat,
  locale: string,
  deps: Deps = live,
): Promise<{ conversationId: string }> {
  const existing = await find(scope)

  if (existing) return { conversationId: existing.sessionId }
  const chat = newSkybergaChat(scope, locale, await deps.resolveRuntime(scope.teamId, scope.userId))

  try {
    await agentConversations().insertOne(chat)
  } catch (error) {
    const winner =
      (error as { code?: number }).code === DUPLICATE_KEY ? await find(scope) : undefined

    if (!winner) throw error

    return { conversationId: winner.sessionId }
  }

  return { conversationId: chat.sessionId }
}
