// The rows a job is about, erased last (MEP-183): the deleted team, and the account with its
// deletion request. Each job is for one generation: a team restored, or deleted again, gets
// another job, and this one stops without erasing anything.
import { teams, users } from '@/lib/identity/shared'

import { TEAM_RETENTION_MS } from '../retention'

import { deletionRequests } from './account-teams'

import type { Parent } from './types'

export const teamParent: Parent = {
  kind: 'team',
  collections: ['teams'],
  check: async (target, generation, parentsDone, session) => {
    if (target.now.getTime() < generation.getTime() + TEAM_RETENTION_MS) return 'too_early'
    const team = await teams().findOne(
      { _id: target.oid },
      { projection: { deletedAt: 1 }, ...(session ? { session } : {}) },
    )

    if (!team) return parentsDone ? 'ok' : 'missing'

    return team.deletedAt?.getTime() === generation.getTime() ? 'ok' : 'superseded'
  },
  fence: async (target, generation, parentsDone, token, session) => {
    if (parentsDone) return true
    const { matchedCount } = await teams().updateOne(
      { _id: target.oid, deletedAt: generation },
      { $set: { erasureFence: token } },
      { session },
    )

    return matchedCount === 1
  },
  erase: async (target, generation, session) => {
    await teams().deleteOne({ _id: target.oid, deletedAt: generation }, { session })
  },
  residue: async (target) => ({ teams: await teams().countDocuments({ _id: target.oid }) }),
}

export const accountParent: Parent = {
  kind: 'account',
  collections: ['users', 'account_deletion_requests'],
  check: async (target, generation, parentsDone, session) => {
    const request = await deletionRequests().findOne({ _id: target.id }, session ? { session } : {})

    if (!request) return 'missing'
    if (request.requestedAt.getTime() !== generation.getTime()) return 'superseded'
    if (
      target.now < request.dueAt ||
      target.now.getTime() < generation.getTime() + TEAM_RETENTION_MS
    )
      return 'too_early'
    // Completed by hand before this job erased the account: someone must look at it.
    if (request.status === 'completed' && !parentsDone) return 'missing'

    return 'ok'
  },
  fence: async (target, generation, _parentsDone, token, session) => {
    const { matchedCount } = await deletionRequests().updateOne(
      { _id: target.id, requestedAt: generation },
      { $set: { erasureFence: token } },
      { session },
    )

    return matchedCount === 1
  },
  erase: async (target, _generation, session) => {
    await users().deleteOne({ _id: target.oid }, { session })
  },
  // As the operator's completion does: the address goes, the receipt stays. Written only with the
  // receipt, so a request marked completed always has one.
  complete: async (target, generation, session) => {
    await deletionRequests().updateOne(
      { _id: target.id, requestedAt: generation, status: { $ne: 'completed' } },
      {
        $set: {
          status: 'completed',
          email: '',
          completedAt: target.now,
          updatedAt: target.now,
          handledBy: 'mexerica-origin-erasure',
          evidence: 'Erased by the automatic erasure of inherited data',
        },
      },
      { session },
    )
  },
  residue: async (target) => ({ users: await users().countDocuments({ _id: target.oid }) }),
}
