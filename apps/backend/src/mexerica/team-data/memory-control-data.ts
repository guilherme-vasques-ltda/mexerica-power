// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const MEMORY_CONTROL_DATA: TeamDataEntry[] = [
  'mexerica_memory_controls',
  'mexerica_memory_reviews',
  'mexerica_memory_writes',
].map((collection) => ({
  collection,
  holds: 'Memory preferences, scoped write counters, review decisions and evidence references',
  exported: false,
  why: 'These private choices and references apply only to the original owner in that team.',
  eraseTeam: (teamId) =>
    db()
      .collection(collection)
      .deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => db().collection(collection).deleteMany({ userId }),
}))
