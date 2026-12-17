import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import {
  agentConversations,
  getConversationBySessionId,
  storeResource,
  upsertConversationShell,
} from '@/lib/agent/db'
import { logEvent } from '@/lib/observability'

import { replaceArchivedBotResourceSession, reserveBotResourceSession } from './idempotency'
import { markSessionWebhookDispatched } from './permission-guard'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionResource } from '@/lib/agent/session-resources'

export type SessionResourceDraft = Omit<SessionResource, 'id' | 'linkedAt'>

export async function listTeamBots(teamId: string): Promise<AgentConversation[]> {
  return await agentConversations()
    .find({
      teamId,
      kind: { $ne: 'channel' },
      avatar: { $type: 'string' },
      archivedAt: { $exists: false },
    })
    .toArray()
}

async function openReservedWorkSession(args: {
  bot: AgentConversation
  teamId: string
  agentRuntime: NonNullable<AgentConversation['agentRuntime']>
  sessionId: string
  resourceDraft: SessionResourceDraft
  sessionTitle: string
  firstMessage: string
}): Promise<AgentConversation> {
  const { bot, teamId, agentRuntime, sessionId, resourceDraft, sessionTitle, firstMessage } = args

  await upsertConversationShell({
    sessionId,
    userId: bot.userId,
    teamId,
    title: sessionTitle.slice(0, 120),
    firstMessage,
    locale: bot.metadata?.locale ?? 'en-US',
    source: 'webhook',
    agentRuntime,
    ...(bot.runtimeId ? { runtimeId: bot.runtimeId, runtimeLabel: bot.runtimeLabel } : {}),
    parentSessionId: bot.sessionId,
    ...(bot.workspace ? { workspace: bot.workspace } : {}),
  })
  await initializeSessionBypass(sessionId, bot.userId, false)
  await markSessionWebhookDispatched(sessionId)

  const resource: SessionResource = {
    ...resourceDraft,
    id: randomUUID(),
    linkedAt: new Date().toISOString(),
  }

  await storeResource({ userId: bot.userId, teamId, sessionId }, resource)
  const stored = await getConversationBySessionId(sessionId)

  return (
    stored ?? {
      sessionId,
      userId: bot.userId,
      teamId: bot.teamId,
      title: sessionTitle.slice(0, 120),
      firstMessage,
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      parentSessionId: bot.sessionId,
      agentRuntime: bot.agentRuntime,
      ...(bot.runtimeId ? { runtimeId: bot.runtimeId, runtimeLabel: bot.runtimeLabel } : {}),
      linkedResources: [resource],
      webhookDispatched: true,
      metadata: { locale: bot.metadata?.locale ?? 'en-US', source: 'webhook' },
    }
  )
}

export async function ensureBotWorkSession(
  bot: AgentConversation,
  resourceDraft: SessionResourceDraft,
  sessionTitle: string,
  firstMessage: string,
): Promise<AgentConversation | null> {
  if (!bot.teamId || !bot.agentRuntime) {
    logEvent('warn', 'mexerica.bot_dispatch.bot_missing_runtime', {
      bot_session_id: bot.sessionId,
      team_id: bot.teamId,
    })

    return null
  }
  const initialWinner = await reserveBotResourceSession({
    teamId: bot.teamId,
    ownerId: bot.userId,
    botId: bot.sessionId,
    resourceKey: resourceDraft.key,
    candidateSessionId: randomUUID(),
  })
  const existing = await getConversationBySessionId(initialWinner)

  if (existing && !existing.archivedAt) {
    await markSessionWebhookDispatched(existing.sessionId)
    const resource: SessionResource = {
      ...resourceDraft,
      id: randomUUID(),
      linkedAt: new Date().toISOString(),
    }

    await storeResource(
      { userId: bot.userId, teamId: bot.teamId, sessionId: existing.sessionId },
      resource,
    )

    return { ...existing, webhookDispatched: true }
  }
  const sessionId = existing?.archivedAt
    ? await replaceArchivedBotResourceSession({
        teamId: bot.teamId,
        botId: bot.sessionId,
        resourceKey: resourceDraft.key,
        previousSessionId: initialWinner,
        nextSessionId: randomUUID(),
      })
    : initialWinner

  return openReservedWorkSession({
    bot,
    teamId: bot.teamId,
    agentRuntime: bot.agentRuntime,
    sessionId,
    resourceDraft,
    sessionTitle,
    firstMessage,
  })
}
