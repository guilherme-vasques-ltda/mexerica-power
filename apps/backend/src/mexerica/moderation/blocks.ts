import { config } from '@/config'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'

export const memberBlocks = () =>
  db().collection<{ _id: string; teamId: string; userId: string; memberId: string }>(
    'mexerica_member_blocks',
  )

const key = (teamId: string, userId: string, memberId: string) =>
  JSON.stringify([teamId, userId, memberId])

export const moderationEnabled = () => config.mexericaSupportTickets.moderationEnabled

function canBeDirect(channel: AgentConversation) {
  return (
    channel.kind === 'channel' &&
    !channel.group &&
    !channel.external &&
    !channel.externalBotDirectLink &&
    !channel.externalBotPrivateRoom
  )
}

export function directPeer(channel: AgentConversation, userId: string) {
  if (!canBeDirect(channel)) return undefined
  const people = conversationParticipantIds(channel)

  return people.length === 2 && people.includes(userId)
    ? people.find((id) => id !== userId)
    : undefined
}

export async function readBlock(teamId: string, userId: string, memberId: string) {
  return Boolean(await memberBlocks().findOne({ _id: key(teamId, userId, memberId) }))
}

export async function writeBlock(
  teamId: string,
  userId: string,
  memberId: string,
  blocked: boolean,
) {
  const _id = key(teamId, userId, memberId)

  if (blocked)
    await memberBlocks().updateOne(
      { _id },
      { $setOnInsert: { teamId, userId, memberId } },
      { upsert: true },
    )
  else await memberBlocks().deleteOne({ _id })
}

export async function allowedMembers(teamId: string, userId: string, memberIds: string[]) {
  if (!moderationEnabled() || memberIds.length === 0) return memberIds
  const rows = await memberBlocks()
    .find({
      _id: { $in: memberIds.flatMap((id) => [key(teamId, userId, id), key(teamId, id, userId)]) },
    })
    .toArray()
  const excluded = new Set(rows.map((row) => (row.userId === userId ? row.memberId : row.userId)))

  return memberIds.filter((id) => !excluded.has(id))
}

async function assertDirectContact(
  teamId: string,
  userId: string,
  peer: string | undefined,
  allowed: typeof allowedMembers,
) {
  if (peer && (await allowed(teamId, userId, [peer])).length === 0)
    throw new AppError(403, 'direct_contact_blocked', 'Direct contact is blocked in this team')
}

export async function assertDirectChannelContact(
  channel: AgentConversation,
  allowed = allowedMembers,
) {
  if (channel.teamId)
    await assertDirectContact(
      channel.teamId,
      channel.userId,
      directPeer(channel, channel.userId),
      allowed,
    )
}

export async function assertChatInvitation(
  channel: AgentConversation,
  actorId: string,
  invitees: readonly string[],
  allowed = allowedMembers,
) {
  if (!channel.teamId || !canBeDirect(channel)) return
  await assertDirectChannelContact(channel, allowed)
  const others = invitees.filter((id) => id !== channel.userId)

  if (
    actorId === channel.userId &&
    conversationParticipantIds(channel).length === 1 &&
    others.length === 1
  )
    await assertDirectContact(channel.teamId, actorId, others[0], allowed)
}
