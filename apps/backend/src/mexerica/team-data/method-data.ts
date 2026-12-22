// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const METHOD_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_method_proposals',
    holds: 'Ways of working a Bot offered to keep, and the fingerprints of refused ones',
    exported: false,
    why: 'Each one belongs to the member who answered it in the original team.',
    eraseTeam: (teamId) =>
      db()
        .collection('mexerica_method_proposals')
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => db().collection('mexerica_method_proposals').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_memory_methods',
    holds: 'Private method confirmations, revision approvals and personal Skill receipts',
    exported: false,
    why: 'Proof of use and personal approvals belong to one member of the original team.',
    eraseTeam: (teamId) =>
      db()
        .collection('mexerica_memory_methods')
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => db().collection('mexerica_memory_methods').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_memory_skill_cleanup',
    holds: 'Pending file receipts for revoked personal Skills',
    exported: false,
    why: 'A receipt permits cleanup of one specific installation in the original personal scope.',
    eraseTeam: (teamId) =>
      db()
        .collection('mexerica_memory_skill_cleanup')
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      db().collection('mexerica_memory_skill_cleanup').deleteMany({ userId }),
  },
]
