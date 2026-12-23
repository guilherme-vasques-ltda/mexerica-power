// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Self-contained on purpose: the room and team helpers of the origin call it before they write.
import { ObjectId } from 'mongodb'

import { config } from '@/config'

import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { isEmailConfigured, sendEmail } from '@/lib/email'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Scope = { teamId: string; userId: string }

type MarkRow = Scope & { _id: string; at: Date }

/** Bots that read plugin or Health data, or were given plugin access: what they read stays in their session. */
export const pluginMarkedBots = () => db().collection<MarkRow>('mexerica_coding_marked_bots')
/** One notice to a team's owner per day about a held-back join. */
export const pluginJoinNotices = () =>
  db().collection<{ _id: string; teamId: string; expiresAt: Date }>('mexerica_coding_join_notices')

/**
 * Guards run while plugins can run (the key is set) or once any Bot was marked: removing the key
 * later does not undo what a Bot already read.
 */
async function guarding() {
  if (config.byos.linear.encryptionKey) return true
  try {
    return (await pluginMarkedBots().countDocuments({}, { limit: 1 })) > 0
  } catch {
    // No database here means no mark was ever written to it either.
    return false
  }
}

export async function markBots(scope: Scope, botIds: readonly string[]) {
  await Promise.all(
    [...new Set(botIds)].map((id) =>
      pluginMarkedBots().updateOne(
        { _id: id },
        { $set: { teamId: scope.teamId, userId: scope.userId }, $setOnInsert: { at: new Date() } },
        { upsert: true },
      ),
    ),
  )
}

/**
 * Marked, or with any plugin access or plan now: reads before the mark existed left none, so a
 * grant, a project view or a plan of the Bot counts too.
 */
export async function markedBots(botIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(botIds)]

  if (!ids.length) return new Set()
  const [marks, connections, plans] = await Promise.all([
    pluginMarkedBots()
      .find({ _id: { $in: ids } }, { projection: { _id: 1 } })
      .toArray(),
    db()
      .collection<{ connection: { grants: Record<string, string>; overview?: string[] } }>(
        'mexerica_coding_connections',
      )
      .find(
        {
          $or: [
            ...ids.map((id) => ({ [`connection.grants.${id}`]: { $exists: true } })),
            { 'connection.overview': { $in: ids } },
          ],
        },
        { projection: { 'connection.grants': 1, 'connection.overview': 1 } },
      )
      .toArray(),
    db()
      .collection<{ botId: string }>('mexerica_coding_plans')
      .distinct('botId', { botId: { $in: ids } }),
  ])
  const found = new Set<string>([...marks.map((mark) => mark._id), ...plans])

  for (const row of connections)
    for (const id of ids)
      if (Object.hasOwn(row.connection.grants, id) || row.connection.overview?.includes(id))
        found.add(id)

  return found
}

export const privateBot = () =>
  new AppError(
    409,
    'plugin_private_bot',
    'This Bot read Mexerica Plugins or Health data and talks only with the person who created it. Use another Bot here.',
  )

async function otherMembers(teamId: string, owner: string) {
  if (!ObjectId.isValid(teamId)) return true
  const team = await teams().findOne({ _id: new ObjectId(teamId) }, { projection: { members: 1 } })

  if (!team) return true

  return team.members.some((member) => !member.deletedAt && member.userId.toHexString() !== owner)
}

type Room = Pick<
  AgentConversation,
  | 'teamId'
  | 'userId'
  | 'participantIds'
  | 'generalAccess'
  | 'agentSessionIds'
  | 'guestAgentIds'
  | 'external'
  | 'webhookId'
  | 'archivedAt'
>

/**
 * Refuses a change that would let someone besides its owner read a marked Bot. `room` is the
 * room as it would be after the change; an archived room never counts.
 */
export async function assertPrivateRoom(room: Room) {
  if (!(await guarding())) return
  if (room.archivedAt || !room.agentSessionIds?.length) return
  const agents = await agentConversations()
    .find(
      { sessionId: { $in: room.agentSessionIds } },
      { projection: { sessionId: 1, userId: 1, avatar: 1, kind: 1 } },
    )
    .toArray()
  const marked = await markedBots(agents.filter((agent) => isBot(agent)).map((a) => a.sessionId))

  for (const bot of agents) {
    if (!marked.has(bot.sessionId)) continue
    const owner = bot.userId
    const shared =
      Boolean(room.external || room.webhookId || room.guestAgentIds?.length) ||
      room.userId !== owner ||
      (room.participantIds ?? []).some((id) => id !== owner) ||
      room.agentSessionIds.length !== agents.length ||
      agents.some((agent) => !isBot(agent) || agent.userId !== owner) ||
      (generalAccessOf(room) !== 'none' && (await otherMembers(room.teamId ?? '', owner)))

    if (shared) throw privateBot()
  }
}

async function room(sessionId: string) {
  return agentConversations().findOne({ sessionId })
}

/** Before a Bot enters a room. */
export async function guardBotJoin(channelId: string, botId: string, guest: boolean) {
  if (!(await guarding())) return
  const current = await room(channelId)

  if (!current) return
  await assertPrivateRoom({
    ...current,
    agentSessionIds: [...new Set([...(current.agentSessionIds ?? []), botId])],
    ...(guest ? { guestAgentIds: [...(current.guestAgentIds ?? []), botId] } : {}),
  })
}

/** Before people are invited to a room. */
export async function guardPeopleJoin(sessionId: string, userIds: readonly string[]) {
  if (!(await guarding())) return
  const current = await room(sessionId)

  if (!current) return
  await assertPrivateRoom({
    ...current,
    participantIds: [...new Set([...(current.participantIds ?? []), ...userIds])],
  })
}

/** Before a room opens to the whole team. */
export async function guardGeneralAccess(
  sessionId: string,
  value: AgentConversation['generalAccess'],
) {
  if (!(await guarding())) return
  const current = await room(sessionId)

  if (current) await assertPrivateRoom({ ...current, generalAccess: value })
}

/** Before an archived room comes back. */
export async function guardRestore(sessionId: string) {
  if (!(await guarding())) return
  const current = await room(sessionId)

  if (current?.kind === 'channel') await assertPrivateRoom({ ...current, archivedAt: undefined })
}

/** Before an external channel is tied to a Bot, or to a room holding one. */
export async function guardExternalLink(sessionId: string) {
  if (!(await guarding())) return
  const current = await room(sessionId)
  const ids = current?.kind === 'channel' ? (current.agentSessionIds ?? []) : [sessionId]

  if ((await markedBots(ids)).size) throw privateBot()
}

const ROOM_SCAN = 1000

/** Rooms open to the whole team that hold a marked Bot; archived ones do not count. */
export async function teamWideMarkedRooms(teamId: string) {
  const rooms = await agentConversations()
    .find(
      { teamId, kind: 'channel', archivedAt: { $exists: false }, generalAccess: { $ne: 'none' } },
      { projection: { sessionId: 1, agentSessionIds: 1 } },
    )
    .limit(ROOM_SCAN + 1)
    .toArray()

  // Too many to read through: treat them all as holding one.
  if (rooms.length > ROOM_SCAN) return rooms
  const marked = await markedBots(rooms.flatMap((r) => r.agentSessionIds ?? []))

  return rooms.filter((r) => (r.agentSessionIds ?? []).some((id) => marked.has(id)))
}

const NOTICE = {
  'pt-BR': {
    subject: 'Uma pessoa não conseguiu entrar na sua equipe',
    text: 'Alguém tentou aceitar o convite para a sua equipe, mas a entrada foi travada: há salas abertas para toda a equipe com um Bot que já leu dados dos Mexerica Plugins ou do app Saúde, e a pessoa nova passaria a ler essas conversas. Para liberar, feche essas salas para a equipe (acesso só para convidados) ou tire delas o Bot, e peça para a pessoa aceitar o convite de novo.',
  },
  en: {
    subject: 'Someone could not join your team',
    text: 'Someone tried to accept the invitation to your team, but joining was held back: rooms open to the whole team hold a Bot that already read Mexerica Plugins or Health data, and the new person would read those conversations. To allow it, limit those rooms to invited people or remove the Bot from them, then ask the person to accept the invitation again.',
  },
}

/** Before an invitation goes out: say now what the invitee would run into on accepting. */
export async function guardTeamInvite(teamId: string) {
  if (!(await guarding())) return
  if ((await teamWideMarkedRooms(teamId)).length)
    throw new AppError(
      409,
      'plugin_team_invite_blocked',
      'Rooms open to the whole team have a Bot that read Mexerica Plugins or Health data, so a new member could not join. Before inviting, limit those rooms to invited people, or remove that Bot from them.',
    )
}

async function firstNoticeToday(teamId: string) {
  try {
    await pluginJoinNotices().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    await pluginJoinNotices().insertOne({
      _id: teamId,
      teamId,
      expiresAt: new Date(Date.now() + 86_400_000),
    })

    return true
  } catch {
    return false
  }
}

/** Before a new member joins: refuse while a team-wide room holds a marked Bot, and tell the owner. */
export async function guardTeamJoin(teamId: string) {
  if (!(await guarding())) return
  if (!(await teamWideMarkedRooms(teamId)).length) return
  const team = ObjectId.isValid(teamId)
    ? await teams().findOne({ _id: new ObjectId(teamId) }, { projection: { ownerID: 1 } })
    : null
  const owner = team ? await users().findOne({ _id: team.ownerID }) : null

  if (owner?.email && isEmailConfigured() && (await firstNoticeToday(teamId))) {
    const copy = owner.language?.toLowerCase().startsWith('pt') ? NOTICE['pt-BR'] : NOTICE.en

    await sendEmail({
      to: owner.email,
      subject: copy.subject,
      text: copy.text,
      html: `<p>${copy.text}</p>`,
    }).catch(() => console.warn('[plugins] team join notice unavailable', teamId))
  }
  throw new AppError(
    409,
    'plugin_team_join_blocked',
    'This team cannot take new members right now. The team owner was told what to do.',
  )
}
