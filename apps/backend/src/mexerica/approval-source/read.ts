import { ObjectId } from 'mongodb'

import { approvalSourceEnabled } from '@/config/mexerica-approval-source'
import { postText } from '@/lib/agent/db/channels'
import { agentMessages } from '@/lib/agent/db/shared'
import { findPendingPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { AppError } from '@/lib/errors'

import { approvalConversation, approvalDestination, channelPostScope } from './channel-quote'

import type { ApprovalSourceAddress, ChannelQuote } from './channel-quote'

type ReadAddress = ApprovalSourceAddress & { waitId: string; teamId: string }

const unavailable = () => new AppError(404, 'not_found', 'Approval source is unavailable')

async function pendingSource(address: ReadAddress) {
  const conversation = await approvalConversation(address)
  const card = conversation?.approvalCards?.find((card) => card.waitId === address.waitId)

  if (
    !conversation ||
    card?.status !== 'waiting' ||
    card.actorUserId !== address.userId ||
    card.toolCallId !== address.toolCallId ||
    card.hasSource !== true
  )
    throw unavailable()

  const wait = await findPendingPreviewWait(address)
  const source = wait?.approvalCard?.source

  if (
    !source ||
    wait.ref !== address.toolCallId ||
    wait.deadlineAt === undefined ||
    wait.deadlineAt <= Date.now() ||
    source.toolCallId !== address.toolCallId ||
    source.sessionId !== address.sessionId ||
    source.userId !== address.userId ||
    source.teamId !== address.teamId ||
    source.approvalConversationId !== conversation._id?.toHexString()
  )
    throw unavailable()

  return { source, deadline: wait.deadlineAt, createdAt: wait.createdAt }
}

async function sourceFilter(source: ChannelQuote) {
  const target = await approvalDestination(source, source.channelId)
  const channel = target?.channel

  if (
    !target ||
    !channel ||
    channel.userId !== source.channelOwnerId ||
    target.speaker.sessionId !== source.speakerId ||
    channel._id?.toHexString() !== source.channelRowId ||
    channel.moderatedMessageIds?.includes(source.messageId)
  )
    throw unavailable()

  return {
    ...channelPostScope(channel),
    _id: new ObjectId(source.messageRowId),
    messageId: source.messageId,
    index: source.index,
    updatedAt: new Date(source.version),
  }
}

/** Reads only. The card and its destination must still be authorized after reading the message. */
export async function readApprovalSource(address: ReadAddress) {
  if (!approvalSourceEnabled()) throw unavailable()
  const pending = await pendingSource(address)
  const { source } = pending
  const message = await agentMessages().findOne(await sourceFilter(source), {
    projection: { parts: 1 },
  })
  const text = postText(message?.parts).trim()

  if (!text) throw unavailable()
  const current = await pendingSource(address)

  if (
    current.createdAt !== pending.createdAt ||
    current.deadline !== pending.deadline ||
    Object.keys(source).some(
      (key) => source[key as keyof ChannelQuote] !== current.source[key as keyof ChannelQuote],
    )
  )
    throw unavailable()

  const stillExists = await agentMessages().findOne(await sourceFilter(source), {
    projection: { _id: 1 },
  })

  if (!stillExists || Date.now() >= current.deadline) throw unavailable()

  return {
    channelId: source.channelId,
    messageId: source.messageId,
    text: text.length > 1200 ? `${text.slice(0, 1200)}…` : text,
  }
}
