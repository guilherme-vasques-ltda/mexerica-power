// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { entries } from '../notebooks/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const NOTEBOOK_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_notebook_entries',
    holds:
      'Bot notebooks, channel notes, project notes and decisions, answers people kept for their agents, projects and team, reader snapshots and hashes that suppress forgotten entries',
    exported: false,
    why: 'Private bot and historical channel audiences cannot be reconstructed in another team',
    eraseTeam: (teamId) => entries().deleteMany({ teamId: sameTeam(teamId) }),
    // Only authorship owns an entry. A channel owner who edited someone else's
    // note loses the editor mark, never the other member's note.
    eraseAccount: async (userId) => {
      await entries().deleteMany({ authorId: userId })
      // A kept answer someone else rewrote keeps saying so, without naming who left.
      const answers = { editorId: userId, target: /^answer:/u }

      await entries().updateMany(answers, { $set: { editorId: '' } })
      await entries().updateMany({ editorId: userId }, { $unset: { editorId: '' } })
    },
  },
]
