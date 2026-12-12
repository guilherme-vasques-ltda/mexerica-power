// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { sharedProjects } from '../shared-projects/store'

import type { TeamDataEntry } from './registry'

export const SHARED_PROJECT_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_shared_projects',
    holds: 'Opt-in project names, notes, reviewed decision text and individual grants',
    exported: false,
    why: 'A team archive must not disclose projects to people outside their explicit grants',
    eraseTeam: (teamId) => sharedProjects().deleteMany({ teamId: teamId.toLowerCase() }),
    eraseAccount: async (userId) => {
      const id = userId.toLowerCase()

      await sharedProjects().deleteMany({ ownerId: id })
      await sharedProjects().updateMany(
        { 'grants.id': id },
        { $pull: { grants: { id } }, $inc: { revision: 1 } },
      )
    },
  },
]
