import { AppError } from '@/lib/errors'

import { liveOrigin } from './dispatch-deliver'
import { advance } from './dispatch-run'
import { activeDispatch, bergaRequests, LIMITS } from './dispatch-store'

import type { BergaRequestDoc, BergaScope } from './dispatch-store'

async function owned(scope: BergaScope, requestId: string) {
  const doc = await bergaRequests().findOne({
    _id: requestId,
    teamId: scope.teamId,
    userId: scope.userId,
  })

  if (!doc || !(await liveOrigin(doc)))
    throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')

  return doc
}

function pauseState(doc: BergaRequestDoc, live: number, nothingPending: boolean) {
  if (doc.status !== 'running') return doc.status
  if (doc.pausedAt) return live ? 'pausing' : 'paused'

  return nothingPending ? 'nothing_to_pause' : 'running'
}

function snapshot(doc: BergaRequestDoc, pausing = false) {
  const counts = {
    pendingCount: 0,
    startingCount: 0,
    runningCount: 0,
    waitingCount: 0,
    uncertainCount: 0,
  }
  const cutoff = Date.now() - LIMITS.startLeaseMs

  for (const step of doc.steps) {
    if (step.status === 'starting') {
      if (!step.startingAt || step.startingAt.getTime() < cutoff) counts.uncertainCount++
      else counts.startingCount++
    } else if (step.status === 'running') counts.runningCount++
    else if (step.status === 'waiting') counts.waitingCount++
    else if (step.status === 'pending') counts.pendingCount++
  }
  const live =
    counts.startingCount + counts.runningCount + counts.waitingCount + counts.uncertainCount
  const state = pauseState(doc, live, pausing && !counts.pendingCount)

  return { id: doc._id, revision: doc.pauseRevision ?? 0, state, ...counts } as const
}

export async function readBergaPause(scope: BergaScope, requestId: string) {
  return snapshot(await owned(scope, requestId))
}

export async function pauseBerga(scope: BergaScope, requestId: string, expectedRevision: number) {
  const doc = await owned(scope, requestId)
  const now = new Date()

  if (doc.status !== 'running' || doc.pausedAt || (doc.pauseRevision ?? 0) !== expectedRevision)
    return snapshot(doc)
  const paused = await bergaRequests().findOneAndUpdate(
    {
      ...activeDispatch(doc),
      userId: doc.userId,
      teamId: doc.teamId,
      'steps.status': 'pending',
      deadlineAt: { $gt: now },
    },
    { $set: { pausedAt: now, updatedAt: now }, $inc: { pauseRevision: 1 } },
    { returnDocument: 'after' },
  )

  return snapshot(paused ?? (await owned(scope, requestId)), true)
}

export async function resumePausedBerga(
  scope: BergaScope,
  requestId: string,
  expectedRevision: number,
) {
  const doc = await owned(scope, requestId)

  if (doc.status !== 'running' || !doc.pausedAt || doc.pauseRevision !== expectedRevision)
    return snapshot(doc)
  const now = new Date()
  const remaining = doc.deadlineAt.getTime() - doc.pausedAt.getTime()
  const result = await bergaRequests().updateOne(
    {
      _id: doc._id,
      teamId: doc.teamId,
      userId: doc.userId,
      status: 'running',
      pausedAt: doc.pausedAt,
      pauseRevision: expectedRevision,
      expiringAt: { $exists: false },
    },
    {
      $set: { resumedAt: now, updatedAt: now, deadlineAt: new Date(now.getTime() + remaining) },
      $unset: { pausedAt: '' },
      $inc: { pauseRevision: 1 },
    },
  )

  if (result.modifiedCount) await advance(doc._id)

  return readBergaPause(scope, requestId)
}
