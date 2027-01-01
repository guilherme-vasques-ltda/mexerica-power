import { getReadableConversation } from '@/lib/agent/db'
import { generalAccessOf, isBot, readableByFilter } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession, getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { getTeamMembers, getTeamMembership } from '@/lib/identity'
import { internalGroup } from '@/mexerica/drive/turn-audience'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { reservedViewFor } from '@/mexerica/reserved-bots/boundary'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { Filter } from 'mongodb'

export type ConversationAudience =
  | { kind: 'private' }
  | { kind: 'shared'; sessionId?: string }
  | { kind: 'only'; sessionId: string; child?: { sessionId: string; ownerId: string } }

export function discloseConversation(
  target: AgentConversation,
  audience: ConversationAudience | null,
) {
  return (
    audience !== null &&
    (audience.kind === 'private' ||
      audience.sessionId === target.sessionId ||
      (audience.kind === 'shared' &&
        !isBot(target) &&
        !isBotChat(target) &&
        generalAccessOf(target) !== 'none'))
  )
}

export function discloseCompactConversation(
  target: AgentConversation,
  audience: ConversationAudience | null,
) {
  return (
    discloseConversation(target, audience) ||
    (audience?.kind === 'only' &&
      audience.child?.sessionId === target.sessionId &&
      audience.child.ownerId === target.userId &&
      !target.kind &&
      !target.botTopicOf &&
      !isBot(target) &&
      target.parentSessionId === audience.sessionId)
  )
}

export function conversationAudienceFilter(
  audience: ConversationAudience,
): Filter<AgentConversation> {
  if (audience.kind === 'private') return {}
  if (audience.kind === 'only') return { sessionId: audience.sessionId }

  return {
    $or: [
      ...(audience.sessionId ? [{ sessionId: audience.sessionId }] : []),
      { avatar: { $exists: false }, generalAccess: { $ne: 'none' } },
    ],
  }
}

export async function confirmConversationListing(
  rows: AgentConversation[],
  viewer: string,
  teamId: string,
  from: string,
  audience: ConversationAudience,
  search: boolean,
) {
  if (!rows.length) return rows
  const ids = rows.map(({ sessionId }) => sessionId)
  const [reserved, links] = await Promise.all([
    reservedViewFor(teamId, from),
    audience.kind === 'private' ? new Set<string>() : externalLinks(ids),
  ])
  const shown = search ? undefined : new Set(reserved.roots)
  const hidden = new Set(search ? [...reserved.hide, ...reserved.roots] : reserved.hide)
  const current = await agentConversations()
    .find({
      $and: [
        {
          teamId,
          sessionId: { $in: ids },
          botTopicOf: { $exists: false },
          external: { $exists: false },
        },
        readableByFilter(viewer, shown),
        conversationAudienceFilter(audience),
      ],
    })
    .toArray()
  const allowed = new Map(
    current
      .filter(
        (row) =>
          !hidden.has(row.sessionId) &&
          !links.has(row.sessionId) &&
          discloseConversation(row, audience),
      )
      .map((row) => [row.sessionId, row]),
  )

  return ids.flatMap((id) => allowed.get(id) ?? [])
}

/** Session MCP tokens can discover their own private task between turns. */
async function ownIdleListing(ctx: PreviewToolContext): Promise<ConversationAudience | null> {
  const { userId, teamId, sessionId } = ctx

  if (
    ctx.callerTurnKey ||
    ctx.callerTurnOrigin ||
    ctx.turnOrigin ||
    (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== userId) ||
    getLocalActiveAgentRun(userId, sessionId)
  )
    return null
  const [origin, member, run, channel, links] = await Promise.all([
    agentConversations().findOne({ sessionId, userId, teamId, generalAccess: 'none' }),
    getTeamMembership(userId, teamId),
    getActiveAgentRunForSession(userId, sessionId),
    agentConversations().findOne(
      { kind: 'channel', agentSessionIds: sessionId, archivedAt: { $exists: false } },
      { projection: { _id: 1 } },
    ),
    externalLinks([sessionId]),
  ])

  if (
    !origin ||
    !member ||
    run ||
    channel ||
    getLocalActiveAgentRun(userId, sessionId) ||
    origin.claudeCodePreviewContext?.activeTurnKey ||
    origin.kind ||
    origin.group ||
    origin.botTopicOf ||
    origin.externalBotDirectLink ||
    origin.externalBotPrivateRoom ||
    origin.meeting ||
    origin.originChannelIds?.length ||
    origin.participantIds?.some((id) => id !== userId) ||
    !internal(origin, teamId, links)
  )
    return null

  return { kind: 'only', sessionId }
}

/** A group's run may read its own room or team-wide records, without inheriting its actor's private access. */
export async function excerptTurnAudience(
  ctx: PreviewToolContext,
  use: 'list' | 'read' = 'read',
): Promise<ConversationAudience | null> {
  if (ctx.slackThread || (ctx.callerTurnKey && ctx.callerTurnKey !== ctx.turnKey)) return null
  if (!ctx.turnKey) return use === 'list' ? ownIdleListing(ctx) : null
  const { teamId, userId, sessionId } = ctx
  const [audience, member] = await Promise.all([
    memoryAudience(ctx),
    getTeamMembership(userId, teamId),
  ])

  if (!member) return null
  if (audience === 'private') return { kind: 'private' }
  const owner = ctx.conversationOwnerUserId ?? userId
  const [origin, run] = await Promise.all([
    agentConversations().findOne({ sessionId, userId: owner, teamId }),
    activeRunForSession(owner, sessionId),
  ])
  const active = origin?.claudeCodePreviewContext

  if (
    !origin ||
    origin.userId !== owner ||
    origin.teamId !== teamId ||
    active?.activeTurnKey !== ctx.turnKey ||
    (active.activeTurnOrigin !== 'user' && active.activeTurnOrigin !== 'trigger') ||
    run?.actorUserId !== userId
  )
    return null
  const channels = await liveChannels(owner, run)

  if (!channels || channels.length > 1) return null
  const delegated = origin.metadata?.source === 'agent.thread'
  const background = active.activeTurnOrigin === 'trigger'

  if (!channels.length && (origin.botTopicOf || delegated || (background && audience !== 'team'))) {
    const links = await externalLinks([sessionId])
    const task = delegated ? { ...origin, metadata: { ...origin.metadata, source: 'app' } } : origin

    if (
      origin.userId !== userId ||
      origin.kind === 'channel' ||
      origin.originChannelIds?.length ||
      origin.participantIds?.some((id) => id !== userId) ||
      (!isBot(origin) && generalAccessOf(origin) !== 'none') ||
      !internal(task, teamId, links)
    )
      return null

    const report = active.threadReportRead

    return {
      kind: 'only',
      sessionId,
      // An internal, channel-less wake can inspect a direct child's report in compact mode.
      ...(background &&
      !origin.botTopicOf &&
      !active.activeScheduledTriggerId &&
      !active.unsignedText &&
      report?.streamId === run.streamId
        ? { child: { sessionId: report.childSessionId, ownerId: userId } }
        : {}),
    }
  }
  if (origin.botTopicOf) return null
  if (!channels.length && active.activeTurnOrigin === 'trigger')
    return audience === 'team' ? { kind: 'shared' } : null
  const roomId = channels[0] ?? sessionId
  const [room, links] = await Promise.all([
    getReadableConversation(roomId, userId, teamId),
    externalLinks([roomId, sessionId]),
  ])

  if (
    !room ||
    !internal(room, teamId, links) ||
    !internal(origin, teamId, links) ||
    (roomId !== sessionId &&
      (room.kind !== 'channel' || !room.agentSessionIds?.includes(sessionId)))
  )
    return null

  if (room.kind === 'channel' && !isBotChat(room)) {
    if (!(await internalGroup(room, teamId))) return null
  } else if (room.participantIds?.some((id) => id !== userId)) {
    const members = new Set((await getTeamMembers(teamId)).map((member) => member.id))

    if (![room.userId, ...room.participantIds].every((id) => members.has(id))) return null
  }

  return { kind: 'shared', sessionId: roomId }
}
