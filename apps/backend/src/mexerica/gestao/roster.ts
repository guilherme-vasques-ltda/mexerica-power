import { ObjectId } from 'mongodb'

import { usageEvents } from '../metering/events'
import {
  SIGN_IN_EVENT_RETENTION_DAYS,
  signInEvents,
  signInsRecordedSince,
} from '../sign-in-events/store'

import { agentConversations } from '@/lib/agent/db'
import { teams, users } from '@/lib/identity/shared'

const iso = (date?: Date) => (date instanceof Date ? date.toISOString() : null)

// Report activity in the team only when the actor is known. Paying for a bot
// does not establish that its owner used it.
export async function roster(id: string) {
  const team = await teams().findOne(
    { _id: new ObjectId(id) },
    {
      projection: { name: 1, ownerID: 1, createdAt: 1, deletedAt: 1, members: 1 },
    },
  )

  if (!team) return null
  const ids = team.members.map((m) => m.userId.toHexString())
  const [accounts, activity, payments, conversations, logins, since] = await Promise.all([
    users()
      .find(
        { _id: { $in: team.members.map((m) => m.userId) } },
        {
          projection: {
            name: 1,
            email: 1,
            createdAt: 1,
            deletedAt: 1,
            mexericaBlockedAt: 1,
            moderationSuspendedAt: 1,
          },
        },
      )
      .toArray(),
    usageEvents()
      .aggregate<{ _id: string; at: Date }>(
        [
          { $match: { teamId: id, status: 'ok', actorUserId: { $in: ids } } },
          { $group: { _id: '$actorUserId', at: { $max: '$at' } } },
        ],
        { maxTimeMS: 4000 },
      )
      .toArray(),
    usageEvents()
      .aggregate<{ _id: string; at: Date }>(
        [
          { $match: { teamId: id, status: 'ok', payerUserId: { $in: ids } } },
          { $group: { _id: '$payerUserId', at: { $max: '$at' } } },
        ],
        { maxTimeMS: 4000 },
      )
      .toArray(),
    agentConversations()
      .aggregate<{ _id: string; at: Date }>([
        { $match: { teamId: id, userId: { $in: ids } } },
        { $group: { _id: '$userId', at: { $max: '$lastActiveAt' } } },
      ])
      .toArray(),
    signInEvents()
      .aggregate<{ _id: string; last: Date }>([
        { $match: { userId: { $in: ids } } },
        { $group: { _id: '$userId', last: { $max: '$at' } } },
      ])
      .toArray(),
    signInsRecordedSince(),
  ])
  const signs = new Map(logins.map((e) => [e._id, e]))
  const byId = new Map(accounts.map((a) => [a._id.toHexString(), a]))
  const used = new Map(activity.map((row) => [row._id, row.at]))
  const paid = new Map(payments.map((row) => [row._id, row.at]))
  const active = new Map(conversations.map((row) => [row._id, row.at]))

  return {
    name: team.name,
    createdAt: iso(team.createdAt),
    deletedAt: iso(team.deletedAt),
    members: team.members.map((m) => {
      const userId = m.userId.toHexString()
      const account = byId.get(userId)
      const login = signs.get(userId)
      const live = account && !account.deletedAt
      const at = used.get(userId)
      const paidAt = paid.get(userId)
      const last = active.get(userId)

      return {
        id: live ? userId : null,
        name: live ? account.name : null,
        email: live ? account.email : null,
        lastLoginAt: iso(login?.last),
        signInCoverage:
          since &&
          account &&
          account.createdAt instanceof Date &&
          account.createdAt >= since &&
          Date.now() - account.createdAt.getTime() <= SIGN_IN_EVENT_RETENTION_DAYS * 86400000
            ? 'full'
            : 'partial',
        createdAt: iso(account?.createdAt),
        erasedAt: iso(account?.deletedAt),
        joinedAt: iso(m.joinedAt),
        leftAt: iso(m.deletedAt),
        role: m.role,
        owner: team.ownerID?.equals(m.userId) ?? false,
        access:
          team.deletedAt || m.deletedAt
            ? 'removed'
            : !live
              ? 'unavailable'
              : account.mexericaBlockedAt || account.moderationSuspendedAt
                ? 'blocked'
                : 'active',
        activityAt:
          last && last >= m.joinedAt && (!m.deletedAt || last <= m.deletedAt) ? iso(last) : null,
        paidAt:
          paidAt && paidAt >= m.joinedAt && (!m.deletedAt || paidAt <= m.deletedAt)
            ? iso(paidAt)
            : null,
        usedAt: at && at >= m.joinedAt && (!m.deletedAt || at <= m.deletedAt) ? iso(at) : null,
      }
    }),
  }
}
