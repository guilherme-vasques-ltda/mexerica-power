import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import {
  agentConversations,
  getConversationBySessionId,
  storeResource,
  upsertConversationShell,
} from '@/lib/agent/db'
import { linkedConversations } from '@/lib/agent/session-resource-lookup'
import { logEvent } from '@/lib/observability'
import { NOT_PROJECT_BOT } from '@/mexerica/projects/bot-marker'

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
      // Only the person who made the project gives work to its own Bot (MEP-1974).
      ...NOT_PROJECT_BOT,
    })
    .toArray()
}

export type EnsureBotWorkSessionResult =
  | { kind: 'ok'; session: AgentConversation }
  | { kind: 'ambiguous'; candidateSessionIds: string[] }
  | { kind: 'unavailable' }

type ExistingSessionLookup =
  | { kind: 'none' }
  | { kind: 'unique'; sessionId: string }
  | { kind: 'ambiguous'; candidateSessionIds: string[] }

/**
 * Reuse `linkedConversations(resourceKey)` so both legacy `linkedResources` and
 * migrated `agent_resource_links` sessions are discovered before atomic upsert.
 * Collects EVERY candidate ID on ambiguity so fallback wakeups can block them all.
 */
async function findExistingActiveBotWorkSession(
  bot: AgentConversation,
  teamId: string,
  resourceKey: string,
): Promise<ExistingSessionLookup> {
  const matches = new Set<string>()

  for await (const conv of linkedConversations(resourceKey)) {
    if (conv.archivedAt) continue
    if (conv.teamId !== teamId || conv.userId !== bot.userId) continue
    if (conv.parentSessionId !== bot.sessionId) continue
    matches.add(conv.sessionId)
  }

  if (matches.size === 0) return { kind: 'none' }
  const [only] = matches

  if (matches.size === 1 && only) return { kind: 'unique', sessionId: only }

  return { kind: 'ambiguous', candidateSessionIds: [...matches] }
}

/** Collect any reserved or linked active session IDs for a Bot + resource (legacy and migrated links). */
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
  for await (const conv of linkedConversations(resourceKey)) {
    if (conv.archivedAt) continue
    if (conv.teamId !== teamId || conv.parentSessionId !== bot.sessionId) continue
    ids.add(conv.sessionId)
  }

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
): Promise<EnsureBotWorkSessionResult> {
  if (!bot.teamId || !bot.agentRuntime) {
    logEvent('warn', 'mexerica.bot_dispatch.bot_missing_runtime', {
      bot_session_id: bot.sessionId,
      team_id: bot.teamId,
    })

    return { kind: 'unavailable' }
  }
  const existingLookup = await findExistingActiveBotWorkSession(bot, bot.teamId, resourceDraft.key)

  if (existingLookup.kind === 'ambiguous') {
    const blocked = new Set(existingLookup.candidateSessionIds)
    const reserved = await botDispatchSessions().findOne(
      { _id: buildSessionReservationKey(bot.teamId, bot.sessionId, resourceDraft.key) },
      { projection: { sessionId: 1 } },
    )

    if (reserved?.sessionId) blocked.add(reserved.sessionId)
    const candidateSessionIds = [...blocked]

    logEvent('warn', 'mexerica.bot_dispatch.ambiguous_existing_sessions', {
      bot_session_id: bot.sessionId,
      team_id: bot.teamId,
      resource_key: resourceDraft.key,
      candidate_count: candidateSessionIds.length,
    })

    return { kind: 'ambiguous', candidateSessionIds }
  }
  const candidateSessionId =
    existingLookup.kind === 'unique' ? existingLookup.sessionId : randomUUID()
  const initialWinner = await reserveBotResourceSession({
    teamId: bot.teamId,
    ownerId: bot.userId,
    botId: bot.sessionId,
    resourceKey: resourceDraft.key,
    candidateSessionId,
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

    return { kind: 'ok', session: { ...existing, webhookDispatched: true } }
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
  const session = await openReservedWorkSession({
    bot,
    teamId: bot.teamId,
    agentRuntime: bot.agentRuntime,
    sessionId,
    resourceDraft,
    sessionTitle,
    firstMessage,
  })

  return { kind: 'ok', session }
}
