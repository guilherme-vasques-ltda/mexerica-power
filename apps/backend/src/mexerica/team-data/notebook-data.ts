// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import { entries } from '../notebooks/store'

import { eraseOwnProjectRows } from './project-deliverables-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const NOTEBOOK_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_notebook_entries',
    holds:
      'Bot notebooks, channel notes, project notes and decisions, reader snapshots and hashes that suppress forgotten entries',
    exported: false,
    why: 'Private bot and historical channel audiences cannot be reconstructed in another team',
    eraseTeam: (teamId) => entries().deleteMany({ teamId: sameTeam(teamId) }),
    // Only authorship owns an entry. A channel owner who edited someone else's
    // note loses the editor mark, never the other member's note. A project's notes and
    // decisions belong to the project: the person's own projects go with them, and elsewhere
    // the text stays without their name on it.
    eraseAccount: async (userId) => {
      await eraseOwnProjectRows(db().collection('mexerica_notebook_entries'), userId)
      await entries().deleteMany({ authorId: userId, audience: { $ne: 'project' } })
      await entries().updateMany({ authorId: userId }, { $set: { authorId: '' } })
      await entries().updateMany(
        { editorId: userId, audience: 'project' },
        { $set: { editorId: '' } },
      )
      await entries().updateMany({ editorId: userId }, { $unset: { editorId: '' } })
      await entries().updateMany(
        { 'decisionHistory.authorId': userId },
        { $set: { 'decisionHistory.$[theirs].authorId': '' } },
        { arrayFilters: [{ 'theirs.authorId': userId }] },
      )
      await entries().updateMany(
        { 'deadlineCheck.approvedBy': userId },
        { $set: { 'deadlineCheck.approvedBy': '' } },
      )
    },
  },
]
