import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { briefPreferences, isDuplicateKey, setupBriefIndexes } from '../brief-store'

import { readMissedRequests, REVIEW_DAYS } from './read'

import type { BriefScope } from '../brief-store'

const KEEP_MS = (REVIEW_DAYS + 1) * 86_400_000

export type ReviewChoice = 'open' | 'resume' | 'resolved' | 'dismissed'
type Change = { enabled: boolean } | { id: string; conversationId: string; choice: ReviewChoice }

async function read(scope: BriefScope) {
  return (await briefPreferences().findOne(scope, { projection: { missedRequestReview: 1 } }))
    ?.missedRequestReview
}

export async function missedRequestReview(scope: BriefScope, now = new Date()) {
  const before = await read(scope)

  if (!before?.enabled) return { enabled: false, items: [] }
  const items = await readMissedRequests(scope, now)
  const current = await read(scope)
  const closed = new Set(current?.closed?.map(({ id }) => id))

  return {
    enabled: current?.enabled === true,
    items:
      current?.enabled && current.revision === before.revision
        ? items.filter(({ id }) => !closed.has(id)).slice(0, 5)
        : [],
  }
}

export async function changeMissedRequestReview(
  scope: BriefScope,
  change: Change,
  now = new Date(),
) {
  await setupBriefIndexes()
  if ('enabled' in change) {
    const patch = {
      $set: { 'missedRequestReview.enabled': change.enabled, updatedAt: now },
      $inc: { 'missedRequestReview.revision': 1 },
    }

    try {
      await briefPreferences().updateOne(scope, { ...patch, $setOnInsert: scope }, { upsert: true })
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
      await briefPreferences().updateOne(scope, patch)
    }

    return missedRequestReview(scope, now)
  }
  const before = await read(scope)

  if (!before?.enabled || before.closed?.some(({ id }) => id === change.id))
    throw noLongerAvailable()
  const available = (await readMissedRequests(scope, now, change.conversationId)).find(
    (item) => item.id === change.id,
  )
  const after = await read(scope)

  if (
    !available ||
    !after?.enabled ||
    after.revision !== before.revision ||
    after.closed?.some(({ id }) => id === change.id) ||
    !(await getTeamMembership(scope.userId, scope.teamId))
  )
    throw noLongerAvailable()
  if (change.choice === 'open' || change.choice === 'resume') return { selected: available }

  const filter = {
    ...scope,
    'missedRequestReview.enabled': true,
    'missedRequestReview.revision': after.revision ?? { $exists: false },
  }

  const saved = await briefPreferences().updateOne(filter, [
    {
      $set: {
        'missedRequestReview.closed': {
          $concatArrays: [
            {
              $filter: {
                input: { $ifNull: ['$missedRequestReview.closed', []] },
                as: 'entry',
                cond: {
                  $and: [
                    { $gte: ['$$entry.at', new Date(now.getTime() - KEEP_MS)] },
                    { $ne: ['$$entry.id', change.id] },
                  ],
                },
              },
            },
            [{ id: change.id, at: now, choice: change.choice }],
          ],
        },
      },
    },
  ])

  if (!saved.matchedCount) throw noLongerAvailable()

  return missedRequestReview(scope, now)
}

function noLongerAvailable() {
  return new AppError(
    404,
    'missed_request_unavailable',
    'This possible omission is no longer available.',
  )
}
