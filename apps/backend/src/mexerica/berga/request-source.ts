import { generalAccessOf } from '@/lib/agent/db/access'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { getTeamMembers } from '@/lib/identity'
import { hasActivePendingUnsignedSteer } from '@/mexerica/connector-provenance'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { signedInOwnerPost } from '@/mexerica/notebooks/post'

import { digest } from './autonomy-store'
import { requestPeriodEnabled } from '@/config/mexerica-berga-autopilot'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Origin = { userId: string; teamId: string; originSessionId: string; originChannelId?: string }
export type RequestSource = { messageId: string; version: string }

export function privateForOwner(room: AgentConversation, userId: string, teamId: string) {
  return (
    room.teamId === teamId &&
    room.userId === userId &&
    room.public !== true &&
    room.botTopicOf === undefined &&
    generalAccessOf(room) === 'none' &&
    conversationParticipantIds(room).every((participant) => participant === userId)
  )
}

async function readSource(origin: Origin, messageId: string) {
  const { userId, teamId, originSessionId, originChannelId } = origin
  const sessionId = originChannelId ?? originSessionId
  const ids = [...new Set([sessionId, originSessionId])]
  const [rooms, links, members] = await Promise.all([
    agentConversations()
      .find({ sessionId: { $in: ids }, userId, teamId })
      .toArray(),
    externalLinks(ids),
    getTeamMembers(teamId),
  ])
  const member = members.find((person) => person.id === userId)
  const root = rooms.find((room) => room.sessionId === originSessionId)
  const room = rooms.find((entry) => entry.sessionId === sessionId)

  if (
    !member ||
    rooms.length !== ids.length ||
    !root ||
    !room ||
    root.parentSessionId ||
    root.kind === 'channel' ||
    rooms.some(
      (entry) => !privateForOwner(entry, userId, teamId) || !internal(entry, teamId, links),
    )
  )
    return
  if (
    originChannelId &&
    ((await ownerBotChat(originSessionId, userId)) !== originChannelId ||
      !(await signedInOwnerPost(userId, sessionId, messageId)))
  )
    return

  // A later human post invalidates this offer, even if it never wakes the Bot.
  // Private channel posts from Bots use role=user too, with a different sender type.
  const message = await agentMessages().findOne(
    { sessionId, userId, role: 'user', 'metadata.sender.type': { $nin: ['agent', 'system'] } },
    { sort: { index: -1 } },
  )
  const meta = message?.metadata

  if (
    message?.messageId !== messageId ||
    message.moderationRemovedAt ||
    message.turnKind ||
    meta?.source !== 'nuphos' ||
    meta.sender.type !== 'user' ||
    meta.sender.id !== userId ||
    meta.sender.onBehalfOf ||
    meta.unattested ||
    meta.cliTokenId ||
    meta.sourceSessionId ||
    meta.requestId ||
    meta.replyTo
  )
    return
  const [part] = message.parts as { type?: string; text?: string }[]

  if (message.parts.length !== 1 || part?.type !== 'text' || typeof part.text !== 'string') return
  const version = digest([
    member.joinedAt,
    root._id,
    room._id,
    root.notebookPublicEpoch,
    room.notebookPublicEpoch,
    root.notebookEpochs,
    room.notebookEpochs,
    message._id,
    message.updatedAt,
    part.text,
  ])

  return { version, citation: part.text, saidAt: message.createdAt }
}

/** Bind the durable request to the active turn's attested message at the tool call. */
async function attestedTurnRequest(ctx: PreviewToolContext, originChannelId?: string) {
  try {
    const { sessionId, userId, teamId, turnKey, turnOrigin, ownerRequestId } = ctx
    const origin = { originSessionId: sessionId, userId, teamId, originChannelId }
    const root = await agentConversations().findOne({ sessionId, userId, teamId })
    const active = root?.claudeCodePreviewContext
    const stamp = active?.notebookSource

    if (
      !root ||
      !stamp ||
      !turnKey ||
      active.activeTurnKey !== turnKey ||
      active.activeTurnOrigin !== turnOrigin ||
      active.unsignedText ||
      hasActivePendingUnsignedSteer(root.pendingUnsignedSteers, turnKey) ||
      active.activeScheduledTriggerId ||
      stamp.channelId !== originChannelId ||
      (originChannelId
        ? turnOrigin !== 'trigger' || stamp.singlePost !== true
        : turnOrigin !== 'user' ||
          active.ownerRequestId !== stamp.messageId ||
          (ownerRequestId !== undefined && ownerRequestId !== stamp.messageId))
    )
      return
    const source = await readSource(origin, stamp.messageId)
    const run = await activeRunForSession(userId, sessionId)

    if (
      !source ||
      !run ||
      run.actorUserId !== userId ||
      run.streamId !== stamp.streamId ||
      // A direct turn has no live channel and a channel wake carries only its own channel.
      (await liveChannels(userId, run))?.join() !== (originChannelId ?? '')
    )
      return

    return {
      reference: { messageId: stamp.messageId, version: source.version },
      text: source.citation,
    }
  } catch {
    // The suggestion is optional; a provenance read must never block delegation.
    return
  }
}

export async function captureRequestSource(
  ctx: PreviewToolContext,
  originChannelId?: string,
): Promise<RequestSource | undefined> {
  if (!requestPeriodEnabled() || (!originChannelId && !ctx.ownerRequestId)) return

  return (await attestedTurnRequest(ctx, originChannelId))?.reference
}

export async function readAttestedOwnerRequest(ctx: PreviewToolContext) {
  if (
    !ctx.turnKey ||
    ctx.turnHuman !== true ||
    ctx.turnOrigin !== 'user' ||
    ctx.callerTurnKey !== ctx.turnKey ||
    ctx.callerTurnOrigin !== 'user'
  )
    return

  return (await attestedTurnRequest(ctx))?.text
}

export async function reloadRequestSource(origin: Origin, ref: RequestSource) {
  const source = await readSource(origin, ref.messageId)

  if (source?.version === ref.version) return source
}
