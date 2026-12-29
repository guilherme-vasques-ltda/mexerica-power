import { entries } from '@/mexerica/notebooks/store'

import { noteTarget } from '../notes'

import type { DecisionStore } from './service'

const activeDecision = (teamId: string, projectId: string, id: string) =>
  ({
    _id: id,
    teamId,
    audience: 'project',
    kind: 'decision',
    target: noteTarget(projectId),
    forgottenAt: null,
    purged: { $ne: true },
  }) as const

export const mongoDecisions: DecisionStore = {
  read: (teamId, projectId, id) =>
    entries().findOne(activeDecision(teamId, projectId, id), {
      projection: { text: 1, version: 1, deadlineCheck: 1 },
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
