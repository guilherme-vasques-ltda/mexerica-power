import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import {
  agentConversations,
  getConversationBySessionId,
  storeResource,
  upsertConversationShell,
} from '@/lib/agent/db'
import { logEvent } from '@/lib/observability'

import {
  botDispatchSessions,
  buildSessionReservationKey,
  replaceArchivedBotResourceSession,
  reserveBotResourceSession,
} from './idempotency'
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

/**
 * Find a single active work session already linked to `(teamId, ownerId, botId, resourceKey)`
 * so the atomic `$setOnInsert` reservation adopts it instead of spawning a duplicate session.
 */
async function findExistingActiveBotWorkSession(
  bot: AgentConversation,
  teamId: string,
  resourceKey: string,
): Promise<string | null> {
  const matches = await agentConversations()
    .find(
      {
        teamId,
        userId: bot.userId,
        parentSessionId: bot.sessionId,
        archivedAt: { $exists: false },
        'linkedResources.key': resourceKey,
      },
      { projection: { sessionId: 1 } },
    )
    .limit(2)
    .toArray()

  return matches.length === 1 ? (matches[0]?.sessionId ?? null) : null
}

/** Collect any reserved or linked active session IDs for a Bot + resource (used when blocking denied wakes). */
export async function findBotResourceSessionIds(
  teamId: string,
  bot: Pick<AgentConversation, 'sessionId' | 'userId'>,
  resourceKey: string,
): Promise<string[]> {
  const ids = new Set<string>()
  const reserved = await botDispatchSessions().findOne(
    { _id: buildSessionReservationKey(teamId, bot.sessionId, resourceKey) },
    { projection: { sessionId: 1 } },
  )

  if (reserved?.sessionId) ids.add(reserved.sessionId)
  const linked = await agentConversations()
    .find(
      {
        teamId,
        parentSessionId: bot.sessionId,
        archivedAt: { $exists: false },
        'linkedResources.key': resourceKey,
      },
      { projection: { sessionId: 1 } },
    )
    .limit(10)
    .toArray()

  for (const row of linked) ids.add(row.sessionId)

  return [...ids]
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
      teamId,
      title: sessionTitle.slice(0, 120),
      firstMessage,
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      parentSessionId: bot.sessionId,
      agentRuntime,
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
  const existingActiveId = await findExistingActiveBotWorkSession(
    bot,
    bot.teamId,
    resourceDraft.key,
  )
  const initialWinner = await reserveBotResourceSession({
    teamId: bot.teamId,
    ownerId: bot.userId,
    botId: bot.sessionId,
    resourceKey: resourceDraft.key,
    candidateSessionId: existingActiveId ?? randomUUID(),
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
