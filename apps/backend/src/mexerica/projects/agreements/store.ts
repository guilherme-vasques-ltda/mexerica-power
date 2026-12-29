import { entries, indexes } from '@/mexerica/notebooks/store'

import { decisionAccess, decisionScope } from '../decision-store'
import { PROJECT_ID } from '../schema'

import type { DecisionStore } from './service'

const activeDecision = (teamId: string, projectId: string, id: string) =>
  ({
    _id: id,
    ...decisionScope(teamId, projectId),
    decisionSubject: { $type: 'string' },
  }) as const

export const mongoDecisions: DecisionStore = {
  access: decisionAccess,
  read: (teamId, projectId, id) =>
    entries().findOne(activeDecision(teamId, projectId, id), {
      projection: { decision: 1, version: 1, deadlineCheck: 1 },
    }),
  async save(teamId, projectId, id, version, expectedId, check) {
    const result = await entries().updateOne(
      {
        ...activeDecision(teamId, projectId, id),
        version,
        ...(expectedId
          ? { 'deadlineCheck.id': expectedId }
          : { deadlineCheck: { $exists: false } }),
      },
      check ? { $set: { deadlineCheck: check } } : { $unset: { deadlineCheck: '' } },
    )

    return result.matchedCount === 1
  },
}

export async function recentDeadlineChecks(teamId: string, userId: string) {
  await indexes()
  const rows = await entries()
    .find(
      {
        teamId,
        audience: 'project',
        kind: 'decision',
        decisionSubject: { $type: 'string' },
        forgottenAt: null,
        sealed: { $exists: false },
        purged: { $ne: true },
        'deadlineCheck.approvedBy': userId,
        projectId: { $regex: PROJECT_ID },
      },
      { projection: { _id: 1, projectId: 1 } },
    )
    .sort({ 'deadlineCheck.approvedAt': -1, _id: 1 })
    .limit(40)
    .toArray()

  return rows.flatMap(({ _id, projectId }) => (projectId ? [{ noteId: _id, projectId }] : []))
}
