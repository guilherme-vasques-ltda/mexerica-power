// The team's default model for new Bots: one connection and one of its models.
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { getTeamMembership } from '@/lib/identity/teams'

import { isMexericaDisposableEmail } from '../disposable-email'

import type { ClientSession } from 'mongodb'

export type TeamDefaultModel = { runtimeId: string; model: string }

type Doc = TeamDefaultModel & { _id: string; updatedAt: Date }

const docs = () => db().collection<Doc>('mexerica_team_default_models')

export async function readTeamDefaultModel(teamId: string): Promise<TeamDefaultModel | null> {
  const doc = await docs().findOne({ _id: teamId })

  return doc ? { runtimeId: doc.runtimeId, model: doc.model } : null
}

type Actor = { userId: string; sessionId: string; signal: AbortSignal }
const denied = () => new AppError(403, 'forbidden', 'Access denied')

async function checkIdentity(actor: Actor, session?: ClientSession) {
  if (!ObjectId.isValid(actor.sessionId) || actor.signal.aborted) throw denied()
  const current = {
    _id: new ObjectId(actor.sessionId),
    userId: actor.userId,
    expiresAt: { $gt: new Date() },
  }
  const dates = { createdAt: 1, expiresAt: 1 }
  const login = session
    ? await userSessions().findOneAndUpdate(
        current,
        { $set: { defaultModelFence: new ObjectId() } },
        { session, projection: dates },
      )
    : await userSessions().findOne(current, { projection: dates })

  if (!login) throw denied()
  const owner = { _id: new ObjectId(actor.userId), deletedAt: { $exists: false as const } }
  const fields = { email: 1, sessionsInvalidBefore: 1 }
  const account = session
    ? await users().findOneAndUpdate(
        owner,
        { $set: { defaultModelFence: new ObjectId() } },
        { session, projection: fields },
      )
    : await users().findOne(owner, { projection: fields })

  if (
    !account ||
    isMexericaDisposableEmail(account.email) ||
    (account.sessionsInvalidBefore !== undefined &&
      Math.floor(login.createdAt.getTime() / 1000) < account.sessionsInvalidBefore)
  )
    throw denied()

  return () => {
    if (actor.signal.aborted || login.expiresAt.getTime() <= Date.now()) throw denied()
  }
}

export async function confirmDefaultModelRead(
  teamId: string,
  actor: Omit<Actor, 'sessionId'> & { sessionId?: string },
) {
  const check = actor.sessionId
    ? await checkIdentity({ ...actor, sessionId: actor.sessionId })
    : undefined

  if (!(await getTeamMembership(actor.userId, teamId))) throw denied()
  check?.()
}

export async function saveTeamDefaultModel(
  teamId: string,
  value: TeamDefaultModel | null,
  actor: Actor,
) {
  await withTransaction(async (session) => {
    const check = await checkIdentity(actor, session)
    const team = await teams().updateOne(
      {
        _id: new ObjectId(teamId),
        deletedAt: { $exists: false },
        members: {
          $elemMatch: {
            userId: new ObjectId(actor.userId),
            role: 'ADMINISTRATOR',
            deletedAt: { $exists: false },
          },
        },
      },
      { $set: { defaultModelFence: new ObjectId() } },
      { session },
    )

    if (!team.matchedCount) throw denied()
    if (value) {
      await docs().updateOne(
        { _id: teamId },
        { $set: { ...value, updatedAt: new Date() } },
        { upsert: true, session },
      )
    } else {
      await docs().deleteOne({ _id: teamId }, { session })
    }
    check()
  })
}

export const eraseTeamDefaultModel = (teamId: string) => docs().deleteOne({ _id: teamId })
