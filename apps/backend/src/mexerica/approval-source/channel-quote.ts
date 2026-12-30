import { z } from 'zod'

import { approvalSourceEnabled } from '@/config/mexerica-approval-source'
import { getConversationBySessionId, getReadableConversation } from '@/lib/agent/db'
import { postText } from '@/lib/agent/db/channels'
import { agentMessages } from '@/lib/agent/db/shared'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { speakerIn } from '@/lib/claude-code-preview/preview-tools/channel-members'
import { getTeamMembership } from '@/lib/identity'

import type { AgentConversation } from '@/lib/agent/db/shared'

const quoteInput = z.object({ channelId: z.guid(), replyTo: z.number().int().nonnegative() })

export type ApprovalSourceAddress = {
  sessionId: string
  userId: string
  toolCallId: string
}

export type ChannelQuote = ApprovalSourceAddress & {
  teamId: string
  approvalConversationId: string
  channelId: string
  channelRowId: string
  channelOwnerId: string
  speakerId: string
  messageId: string
  messageRowId: string
  index: number
  version: number
}

export async function approvalConversation({
  sessionId,
  userId,
  teamId,
}: ApprovalSourceAddress & { teamId: string }) {
  if (!(await getTeamMembership(userId, teamId))) return null
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  return conversation?.teamId === teamId && (await canReplyIn(conversation, userId))
    ? conversation
    : null
}

/** The action's recipient is also the only channel from which this action can cite. */
export async function approvalDestination(
  { sessionId, userId, teamId }: ApprovalSourceAddress & { teamId: string },
  channelId: string,
) {
  const readable = await getReadableConversation(channelId, userId, teamId)

  if (readable?.kind !== 'channel' || readable.teamId !== teamId || readable.external) return null
  const target = await speakerIn({ sessionId, teamId }, channelId).catch(() => null)

  if (!target?.channel._id || !target.channel._id.equals(readable._id)) return null

  return target
}

export const channelPostScope = (channel: AgentConversation) => ({
  sessionId: channel.sessionId,
  userId: channel.userId,
  moderationRemovedAt: { $exists: false },
})

/** Use only an explicit quote in this exact internal post call, from the full pre-preview input. */
export async function bindChannelQuote(
  address: ApprovalSourceAddress,
  input: unknown,
): Promise<ChannelQuote | undefined> {
  if (!approvalSourceEnabled()) return undefined
  const parsed = quoteInput.safeParse(input)

  if (!parsed.success) return undefined
  const { channelId, replyTo: index } = parsed.data
  const origin = await getConversationBySessionId(address.sessionId)

  if (!origin?.teamId || !origin._id) return undefined
  const scope = { ...address, teamId: origin.teamId }
  const conversation = await approvalConversation(scope)

  if (!conversation?._id?.equals(origin._id)) return undefined
  const destination = await approvalDestination(scope, channelId)

  if (!destination?.channel._id) return undefined
  const { channel, speaker } = destination
  const message = await agentMessages().findOne({ ...channelPostScope(channel), index })
  const version = message?.updatedAt?.getTime()

  if (
    !message?._id ||
    !message.messageId ||
    channel.moderatedMessageIds?.includes(message.messageId) ||
    !postText(message.parts).trim() ||
    !Number.isFinite(version)
  )
    return undefined

  return {
    ...scope,
    approvalConversationId: origin._id.toHexString(),
    channelId,
    channelRowId: channel._id.toHexString(),
    channelOwnerId: channel.userId,
    speakerId: speaker.sessionId,
    messageId: message.messageId,
    messageRowId: message._id.toHexString(),
    index,
    version: message.updatedAt.getTime(),
  }
}
