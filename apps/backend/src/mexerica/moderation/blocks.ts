import { config } from '@/config'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'

export const MEMBER_BLOCK_COLLECTION = 'mexerica_member_blocks'

export const memberBlocks = () =>
  db().collection<{ _id: string; teamId: string; userId: string; memberId: string }>(
    MEMBER_BLOCK_COLLECTION,
  )

const key = (teamId: string, userId: string, memberId: string) =>
  JSON.stringify([teamId, userId, memberId])

export const moderationEnabled = () => config.mexericaSupportTickets.moderationEnabled

export function isHumanChat(channel: AgentConversation) {
  return (
    channel.kind === 'channel' &&
    !channel.group &&
    !channel.external &&
    !channel.externalBotDirectLink &&
    !channel.externalBotPrivateRoom &&
    !channel.agentSessionIds?.length
  )
}

export function directPeer(channel: AgentConversation, userId: string) {
  if (!isHumanChat(channel)) return undefined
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

export async function assertDirectContact(
  teamId: string,
  userId: string,
  peer: string | undefined,
) {
  if (peer && (await allowedMembers(teamId, userId, [peer])).length === 0)
    throw new AppError(403, 'direct_contact_blocked', 'Direct contact is blocked in this team')
}
