// The management area's records of one account and one team: masked on the server, read only,
// and never what a person wrote. What was never recorded comes back as null, never as zero.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentDevices } from '@/lib/agent/devices/store'
import { db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { findGestaoAccount, MASKED } from './accounts'
import { maskEmail, maskName } from './masking'

import type { GestaoAccountRow } from './accounts'

const OBJECT_ID = /^[a-f0-9]{24}$/i

export const isRecordId = (value: unknown): value is string =>
  typeof value === 'string' && OBJECT_ID.test(value) && ObjectId.isValid(value)

export type GestaoAccountProfile = GestaoAccountRow & {
  /** No plan is sold yet: every account is free, with no end. */
  plan: { kind: 'free'; endsAt: null }
  secondFactor: { enabled: boolean; passkeys: number }
  teams: { id: string; name: string; role: string; joinedAt: string | null }[]
  deletionDueAt: string | null
}

export type GestaoTeamProfile = {
  id: string
  /** Only its initials: a team's name is written by people and can tell who they are. */
  name: string
  createdAt: string | null
  owner: { id: string; email: string } | null
  members: { id: string; email: string; name: string; role: string; joinedAt: string | null }[]
  /** Computers the team can reach, its own Boxes included. */
  computers: number
  /** The latest activity of any of the team's Bot conversations; null when there is none. */
  lastActiveAt: string | null
}

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : null)

const deletionRequests = () =>
  db().collection<{ _id: string; status: string; dueAt?: Date }>('account_deletion_requests')

export async function accountProfile(
  id: string,
  now = new Date(),
  shown = MASKED,
): Promise<GestaoAccountProfile | null> {
  if (!isRecordId(id)) return null
  const row = await findGestaoAccount({ id }, now, shown)

  if (!row) return null
  const _id = new ObjectId(id)
  const [account, memberships, deletion] = await Promise.all([
    users().findOne({ _id }, { projection: { 'mfa.enabledAt': 1, 'mfa.passkeys.id': 1 } }),
    teams()
      .find(
        {
          deletedAt: { $exists: false },
          members: { $elemMatch: { userId: _id, deletedAt: { $exists: false } } },
        },
        { projection: { name: 1, members: 1 } },
      )
      .sort({ createdAt: 1 })
      .toArray(),
    deletionRequests().findOne(
      { _id: id, status: { $ne: 'completed' } },
      { projection: { dueAt: 1 } },
    ),
  ])

  return {
    ...row,
    plan: { kind: 'free', endsAt: null },
    secondFactor: {
      enabled: account?.mfa?.enabledAt instanceof Date,
      passkeys: account?.mfa?.passkeys?.length ?? 0,
    },
    teams: memberships.map((team) => {
      const member = team.members.find((m) => m.userId.equals(_id) && !m.deletedAt)

      return {
        id: team._id.toHexString(),
        name: shown.name(team.name),
        role: member?.role ?? 'member',
        joinedAt: iso(member?.joinedAt),
      }
    }),
    deletionDueAt: iso(deletion?.dueAt),
  }
}

export async function teamProfile(id: string): Promise<GestaoTeamProfile | null> {
  if (!isRecordId(id)) return null
  const team = await teams().findOne(
    { _id: new ObjectId(id), deletedAt: { $exists: false } },
    { projection: { name: 1, createdAt: 1, ownerID: 1, members: 1 } },
  )

  if (!team) return null
  const live = team.members.filter((m) => !m.deletedAt)
  const ids = live.map((m) => m.userId)
  const [people, computers, activity] = await Promise.all([
    users()
      .find(
        { _id: { $in: ids }, deletedAt: { $exists: false } },
        { projection: { email: 1, name: 1 } },
      )
      .toArray(),
    agentDevices().countDocuments({ $or: [{ 'access.teamId': id }, { 'box.teamId': id }] }),
    agentConversations()
      .aggregate<{ at: Date }>([
        { $match: { teamId: id } },
        { $group: { _id: null, at: { $max: '$lastActiveAt' } } },
      ])
      .toArray(),
  ])
  const byId = new Map(people.map((p) => [p._id.toHexString(), p]))
  const owner = team.ownerID ? byId.get(team.ownerID.toHexString()) : undefined

  return {
    id,
    name: maskName(team.name),
    createdAt: iso(team.createdAt),
    owner: owner ? { id: owner._id.toHexString(), email: maskEmail(owner.email) } : null,
    members: live
      .filter((m) => byId.has(m.userId.toHexString()))
      .map((m) => {
        const person = byId.get(m.userId.toHexString())!

        return {
          id: m.userId.toHexString(),
          email: maskEmail(person.email),
          name: maskName(person.name),
          role: m.role,
          joinedAt: iso(m.joinedAt),
        }
      }),
    computers,
    lastActiveAt: iso(activity[0]?.at),
  }
}
