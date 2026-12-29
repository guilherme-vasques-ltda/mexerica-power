import { getReadableConversation } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { getTeamMembers, getTeamMembership } from '@/lib/identity'
import { internalGroup } from '@/mexerica/drive/turn-audience'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type ConversationAudience = { kind: 'private' } | { kind: 'shared'; sessionId?: string }

export function discloseConversation(
  target: AgentConversation,
  audience: ConversationAudience | null,
) {
  return (
    audience !== null &&
    (audience.kind === 'private' ||
      audience.sessionId === target.sessionId ||
      (!isBot(target) && !isBotChat(target) && generalAccessOf(target) !== 'none'))
  )
}

/** A group's run may read its own room or team-wide records, without inheriting its actor's private access. */
export async function excerptTurnAudience(
  ctx: PreviewToolContext,
): Promise<ConversationAudience | null> {
  if (!ctx.turnKey || ctx.slackThread || (ctx.callerTurnKey && ctx.callerTurnKey !== ctx.turnKey))
    return null
  const { teamId, userId, sessionId } = ctx
  const [audience, member] = await Promise.all([
    memoryAudience(ctx),
    getTeamMembership(userId, teamId),
  ])

  if (!member) return null
  if (audience === 'private') return { kind: 'private' }
  const owner = ctx.conversationOwnerUserId ?? userId
  const [origin, run] = await Promise.all([
    getReadableConversation(sessionId, owner, teamId),
    activeRunForSession(owner, sessionId),
  ])
  const active = origin?.claudeCodePreviewContext

  if (
    !origin ||
    origin.userId !== owner ||
    origin.teamId !== teamId ||
    origin.botTopicOf ||
    active?.activeTurnKey !== ctx.turnKey ||
    (active.activeTurnOrigin !== 'user' && active.activeTurnOrigin !== 'trigger') ||
    run?.actorUserId !== userId
  )
    return null
  const channels = await liveChannels(owner, run)

  if (!channels || channels.length > 1) return null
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
