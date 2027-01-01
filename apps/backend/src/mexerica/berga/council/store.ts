import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import { OPEN_STATUSES } from './types'

import type { CouncilDocument, CouncilRound, CouncilScope } from './types'

export const councils = () => db().collection<CouncilDocument>('mexerica_berga_councils')
const preferences = () =>
  db().collection<CouncilScope & { _id: string; enabled: boolean; stoppedBefore?: Date }>(
    'mexerica_berga_council_settings',
  )

const keyOf = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')

export const councilKey = (scope: CouncilScope, originSessionId: string, decisionId: string) =>
  keyOf(scope.teamId, scope.userId, originSessionId, decisionId)
const ownerKey = (scope: CouncilScope) => keyOf(scope.teamId, scope.userId)

export const isOpen = (round: CouncilRound) =>
  OPEN_STATUSES.some((status) => status === round.status)

export const documentKey = (doc: CouncilDocument) => ({
  _id: doc._id,
  ...scopeOf(doc),
  originSessionId: doc.originSessionId,
  decisionId: doc.decisionId,
  sequence: doc.sequence,
  'current.version': doc.current.version,
})

export const scopeOf = ({ teamId, userId }: CouncilScope): CouncilScope => ({ teamId, userId })

export const readCouncilSettings = async (scope: CouncilScope) => ({
  enabled: (await preferences().findOne({ _id: ownerKey(scope), ...scope }))?.enabled !== false,
})

export const councilStopCutoff = async (scope: CouncilScope) =>
  (
    await preferences().findOne(
      { _id: ownerKey(scope), ...scope },
      {
        projection: { stoppedBefore: 1 },
      },
    )
  )?.stoppedBefore

export async function writeCouncilSettings(
  scope: CouncilScope,
  enabled: boolean,
  stoppedBefore?: Date,
) {
  await preferences().updateOne(
    { _id: ownerKey(scope), ...scope },
    { $set: { enabled }, ...(stoppedBefore ? { $max: { stoppedBefore } } : {}) },
    { upsert: true },
  )

  return { enabled }
}

/** Compare and swap the current review. Polling never touches this state. */
export const saveRound = (doc: CouncilDocument, current: CouncilRound) =>
  councils().findOneAndUpdate(
    documentKey(doc),
    { $set: { current }, $inc: { sequence: 1 } },
    { returnDocument: 'after' },
  )

export async function setupCouncilIndexes() {
  await Promise.all([
    councils().createIndex({ teamId: 1, userId: 1, 'current.createdAt': -1 }),
    councils().createIndex({ 'current.status': 1, 'current.deadlineAt': 1 }),
    councils().createIndex({ participantBotIds: 1 }),
  ])
}

export const dueSteps = (now: Date, limit: number) =>
  councils()
    .find({
      $or: [
        { 'current.status': { $in: [...OPEN_STATUSES] }, 'current.deadlineAt': { $lte: now } },
        {
          'current.status': { $in: ['queued', 'running'] },
          'current.claim.token': { $exists: false },
        },
        {
          'current.status': { $in: ['running', 'paused'] },
          'current.claim.leaseUntil': { $lte: now },
        },
      ],
    })
    .sort({ 'current.deadlineAt': 1, _id: 1 })
    .limit(limit)
    .toArray()
