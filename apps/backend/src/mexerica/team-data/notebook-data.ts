// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { entries } from '../notebooks/store'

import type { TeamDataEntry } from './registry'

export const NOTEBOOK_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_notebook_entries',
    holds:
      'Bot notebooks, channel notes, reader snapshots and hashes that suppress forgotten entries',
    exported: false,
    why: 'Private bot and historical channel audiences cannot be reconstructed in another team',
    eraseTeam: (teamId) => entries().deleteMany({ teamId }),
    eraseAccount: (userId) =>
      entries().deleteMany({ $or: [{ authorId: userId }, { editorId: userId }] }),
  },
]
