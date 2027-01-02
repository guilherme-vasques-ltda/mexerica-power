// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { isBot } from '@/lib/agent/db/access'
import { isChannel } from '@/lib/agent/db/channels'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { externalLinks, internal } from '../internal-audience'

import type { AgentState } from './agents'
import type { Bell } from './bell-rules'
import type { ExternalBotProvider } from './providers'
import type { ConsultationRef } from '../berga/consultation'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ClientSession, Filter } from 'mongodb'

export type Scope = { teamId: string; userId: string }
export type Grant = {
  channel: string
  epoch: string
  kind: 'direct' | 'room'
  paused?: true
  lastCheckInAt?: Date
}
export type Turn = {
  id: string
  request: string
  channel: string
  epoch: string
  text: string
  createdAt?: Date
  expiresAt: Date
  state: 'pending' | 'claimed' | 'answered' | 'canceled'
  /** Only the first checkout has a lease. A second checkout is final. */
  claimUntil?: Date
  attempt?: 1 | 2
  answerHash?: string
  noticeAcceptedAt?: Date
  fetchedAt?: Date
  answeredAt?: Date
  /** A Berga step's question: it waits and is answered only until the deadline the person approved. */
  consultation?: ConsultationRef
}
/** Every hour on the hour from `from` to `to`, every day, in `timeZone`. */
export type Schedule = { from: number; to: number; timeZone: string }
export type Link = Scope & {
  _id: string
  name: string
  account: string
  /** Absent on links stored before providers existed: those are Grok links. */
  provider?: ExternalBotProvider
  expiresAt: Date
  invite?: string
  bearer?: string
  revoked?: true
  seenAt?: Date
  /** Grok links only: the routine webhook that wakes Grok. */
  bell?: Bell
  /** Bots that come by on their own: when the owner asked them to check in. */
  schedule?: Schedule
  scheduleChangedAt?: Date
  /** Capy and Devin chats only: where Mexerica sends and reads through their API. */
  agent?: AgentState
  grants: Grant[]
  turns: Turn[]
}
export const bridgeLinks = () => db().collection<Link>('mexerica_external_bot_bridge')
export const unavailable = () =>
  new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')
export const conflict = () =>
  new AppError(409, 'bridge_conflict', 'Pedido divergente ou limite atingido.')
export const hash = (input: string) => sha256Hex(input)
export const key = () => randomBytes(32).toString('base64url')
export const after = (minutes: number) => ({
  $dateAdd: { startDate: '$$NOW', unit: 'minute', amount: minutes },
})
export const activeClock = { $gt: ['$expiresAt', '$$NOW'] }
export const live = (scope: Scope) => ({
  ...scope,
  revoked: { $ne: true as const },
  $expr: activeClock,
})
export const turnLimit = 40
/** A connection lasts this long and renews every time the connector uses it. */
export const LINK_DAYS = 30
export const linkLife = () => after(LINK_DAYS * 24 * 60)
export const dueDeletion = (userId: string, session?: ClientSession) =>
  db()
    .collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
    .findOne(
      {
        _id: userId,
        $expr: { $lte: ['$dueAt', '$$NOW'] },
        dueAt: { $type: 'date' },
      },
      { session, projection: { _id: 1 } },
    )
export const turnActive = (id: string, epoch: string, state?: Turn['state']) => ({
  $anyElementTrue: [
    {
      $map: {
        input: '$turns',
        as: 'turn',
        in: {
          $and: [
            { $eq: ['$$turn.id', id] },
            { $eq: ['$$turn.epoch', epoch] },
            { $gt: ['$$turn.expiresAt', '$$NOW'] },
            ...(state ? [{ $eq: ['$$turn.state', state] }] : []),
          ],
        },
      },
    },
  ],
})

export async function member(scope: Scope, session?: ClientSession, fence = true) {
  if (!ObjectId.isValid(scope.teamId) || !ObjectId.isValid(scope.userId)) throw unavailable()
  const userId = new ObjectId(scope.userId)
  const filter = {
    _id: new ObjectId(scope.teamId),
    deletedAt: { $exists: false },
    members: { $elemMatch: { userId, deletedAt: { $exists: false } } },
  }
  const team =
    session && fence
      ? (await teams().updateOne(filter, { $inc: { externalBotBridgeFence: 1 } }, { session }))
          .matchedCount
      : await teams().findOne(filter, { projection: { _id: 1 }, session })
  const userFilter = { _id: userId, deletedAt: { $exists: false } }
  const user =
    session && fence
      ? await users().findOneAndUpdate(
          userFilter,
          { $inc: { externalBotBridgeFence: 1 } },
          {
            session,
            projection: { _id: 1, name: 1 },
          },
        )
      : await users().findOne(userFilter, { projection: { _id: 1, name: 1 }, session })

  if (!team || !user || (await dueDeletion(scope.userId, session))) throw unavailable()

  return user.name
}

export async function channelGuard(
  scope: Scope,
  channel: string,
): Promise<Filter<AgentConversation>> {
  const room = await agentConversations().findOne({ ...scope, sessionId: channel })
  const agents = room?.agentSessionIds ?? []

  if (agents.length > 12) throw unavailable()
  const links = await externalLinks([channel, ...agents])

  if (
    !room ||
    !isChannel(room) ||
    !internal(room, scope.teamId, links) ||
    room.generalAccess !== 'none' ||
    room.participantIds?.some((id) => id !== scope.userId)
  )
    throw unavailable()
  if (agents.length) {
    const roster = await agentConversations()
      .find({ ...scope, sessionId: { $in: agents } })
      .toArray()

    if (
      roster.length !== agents.length ||
      roster.some((bot) => !isBot(bot) || !internal(bot, scope.teamId, links))
    )
      throw unavailable()
  }

  return {
    ...scope,
    sessionId: channel,
    kind: 'channel',
    generalAccess: 'none',
    archivedAt: { $exists: false },
    external: { $exists: false },
    public: { $ne: true },
    webhookId: { $exists: false },
    'guestAgentIds.0': { $exists: false },
    agentSessionIds: room.agentSessionIds ?? { $exists: false },
    $or: [
      { participantIds: { $exists: false } },
      { participantIds: { $size: 0 } },
      { participantIds: { $not: { $elemMatch: { $ne: scope.userId } } } },
    ],
  }
}

export function source(scope: Scope, id: string, session?: ClientSession) {
  return bridgeLinks()
    .aggregate<Link & { mongoNow: Date }>(
      [
        { $match: { ...live(scope), _id: id, bearer: { $exists: true } } },
        { $set: { mongoNow: '$$NOW' } },
      ],
      { session },
    )
    .next()
}

export const channelText = (value: string) => value.replace(/[\\`*_[\]<>!~|]/gu, '\\$&')

export const sweepScope = (skipTeams: readonly string[], allowed?: readonly Scope[]) => ({
  teamId: { $nin: [...skipTeams] },
  ...(allowed && { $and: [allowed.length ? { $or: [...allowed] } : { _id: { $in: [] } }] }),
})
