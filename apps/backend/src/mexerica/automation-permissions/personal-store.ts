// Owner-only, distinct from native actions. A revoked row keeps the protected execution mode
// selected, so that a later scheduled fire can never silently fall through to the ordinary Bot.
import { randomUUID } from 'node:crypto'

import { MongoServerError, ObjectId } from 'mongodb'

import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { withTransaction } from '@/lib/db'

import { fenceRow } from '../team-data/fence'

import { automationPermissions } from './store'

import type { ReadArea, ReadScope } from './personal-scope'
import type { PermissionScope } from './store'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { ClientSession } from 'mongodb'

export type ReadGrant = PermissionScope & {
  _id: ObjectId
  kind: 'personal_read'
  target: ReadArea
  botId: string
  sessionId: string
  approvedAt: Date
  version: string
  basis: string
  scope?: ReadScope
  creation?: number | null
  fence?: number
}

export type ReadOutcome = 'pending' | 'read' | 'denied' | 'failed' | 'expired'
export type ReadRun = PermissionScope & {
  _id: ObjectId
  kind: 'personal_read_run'
  target: string
  botId: string
  sessionId: string
  approvedAt: Date
  personalReadExpiresAt: Date
  areas: ReadArea[]
  outcome: ReadOutcome
  versions: string[]
}

type ReadReport = Pick<
  ReadRun,
  'triggerId' | 'teamId' | 'userId' | 'botId' | 'sessionId' | 'areas' | 'personalReadExpiresAt'
> & {
  _id: ObjectId
  kind: 'personal_read_report'
  target: string
  answer: EncryptedSecret
}

const grants = () => automationPermissions<ReadGrant>()
const runs = () => automationPermissions<ReadRun>()
const reports = () => automationPermissions<ReadReport>()
const lifetimeMs = 30 * 86_400_000

export const personalGrants = (
  owner: Omit<PermissionScope, 'triggerId'> & { triggerId?: string },
) =>
  grants()
    .find({ ...owner, kind: 'personal_read' })
    .toArray()

export async function writePersonalGrant(
  owner: PermissionScope,
  scope: ReadScope,
  destination: { botId: string; sessionId: string; basis: string; creation: number | null },
  expected: string | null,
  session: ClientSession,
  now = new Date(),
): Promise<boolean> {
  const key = { ...owner, kind: 'personal_read' as const, target: scope.area }

  try {
    const result = await grants().updateOne(
      { ...key, version: expected ?? { $exists: false } },
      { $set: { ...key, ...destination, scope, version: randomUUID(), approvedAt: now } },
      { upsert: expected === null, session },
    )

    return result.matchedCount === 1 || result.upsertedCount === 1
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return false
    throw error
  }
}

export async function revokePersonalGrants(
  owner: Omit<PermissionScope, 'triggerId'> & { triggerId?: string },
  area?: ReadArea,
  session?: ClientSession,
) {
  await grants().updateMany(
    { ...owner, kind: 'personal_read', ...(area ? { target: area } : {}) },
    { $unset: { scope: '', creation: '' }, $set: { version: randomUUID() } },
    { session },
  )
  await reports().deleteMany(
    { ...owner, kind: 'personal_read_report', ...(area ? { areas: area } : {}) },
    { session },
  )
}

export function recentPersonalRuns(owner: PermissionScope) {
  return runs()
    .find({ ...owner, kind: 'personal_read_run', personalReadExpiresAt: { $gt: new Date() } })
    .sort({ approvedAt: -1 })
    .limit(20)
    .toArray()
}

export function privatePersonalRun(owner: PermissionScope, id: ObjectId) {
  return runs().findOne({
    ...owner,
    _id: id,
    kind: 'personal_read_run',
    outcome: 'read',
    personalReadExpiresAt: { $gt: new Date() },
  })
}

export async function claimPersonalRun(
  owner: PermissionScope,
  configRevision: number,
  slot: Date,
  snapshot: ReadGrant[],
  now: Date,
) {
  const [first] = snapshot

  if (!first) return null
  const _id = new ObjectId()

  try {
    let claimed = false

    await withTransaction(async (session) => {
      claimed = false
      if (
        !(await fenceRow(
          agentTriggers(),
          {
            _id: new ObjectId(owner.triggerId),
            teamId: owner.teamId,
            userId: owner.userId,
            personalReads: true,
            enabled: true,
            ...triggerConfigRevisionFilter(configRevision),
          },
          session,
        ))
      )
        return
      await runs().insertOne(
        {
          ...owner,
          _id,
          kind: 'personal_read_run',
          target: slot.toISOString(),
          botId: first.botId,
          sessionId: first.sessionId,
          approvedAt: now,
          personalReadExpiresAt: new Date(now.getTime() + lifetimeMs),
          areas: snapshot.map(({ target }) => target),
          versions: snapshot.map(({ version }) => version),
          outcome: 'pending',
        },
        { session },
      )
      claimed = true
    })

    return claimed ? _id : null
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return null
    throw error
  }
}

export async function finishPersonalRun(
  _id: ObjectId,
  outcome: Exclude<ReadOutcome, 'pending'>,
  session?: ClientSession,
) {
  await runs().updateOne(
    { _id, kind: 'personal_read_run', outcome: 'pending' },
    { $set: { outcome } },
    { session },
  )
}

export async function savePrivatePersonalReport(
  _id: ObjectId,
  answer: EncryptedSecret,
  session: ClientSession,
) {
  const run = await runs().findOne(
    { _id, kind: 'personal_read_run', outcome: 'pending' },
    { session },
  )

  if (!run) return false
  const { teamId, userId, triggerId, botId, sessionId, areas, personalReadExpiresAt } = run

  await reports().insertOne(
    {
      _id: new ObjectId(),
      kind: 'personal_read_report',
      target: _id.toHexString(),
      teamId,
      userId,
      triggerId,
      botId,
      sessionId,
      areas,
      personalReadExpiresAt,
      answer,
    },
    { session },
  )
  await finishPersonalRun(_id, 'read', session)

  return true
}

export const privatePersonalReport = (owner: PermissionScope, id: ObjectId) =>
  reports().findOne({
    ...owner,
    kind: 'personal_read_report',
    target: id.toHexString(),
    personalReadExpiresAt: { $gt: new Date() },
  })

export async function fencePersonalVersions(
  owner: PermissionScope,
  versions: string[],
  session: ClientSession,
) {
  for (const version of versions) {
    const { matchedCount } = await grants().updateOne(
      { ...owner, kind: 'personal_read', version, scope: { $exists: true } },
      { $inc: { fence: 1 } },
      { session },
    )

    if (matchedCount !== 1) return false
  }

  return true
}
