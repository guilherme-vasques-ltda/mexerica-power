// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const plugins: TeamDataEntry[] = [
  'mexerica_coding_connections',
  'mexerica_coding_plans',
  'mexerica_coding_marked_bots',
  'mexerica_coding_join_notices',
  'mexerica_coding_reads',
].map((name) => ({
  collection: name,
  holds:
    'Private coding plugin credentials, project permissions, sealed task receipts, Bot marks or turn markers',
  exported: false as const,
  why: 'Personal credentials and private work do not migrate to another server',
  eraseAccount: (userId: string) => db().collection(name).deleteMany({ userId }),
  eraseTeam: (teamId: string) =>
    db()
      .collection(name)
      .deleteMany({ teamId: sameTeam(teamId) }),
}))

export const CODING_PLUGIN_DATA: TeamDataEntry[] = [
  ...plugins,
  {
    collection: 'mexerica_plan_status_approvals',
    holds: 'Scoped plan status consent, revocation and use receipts',
    exported: false,
    why: 'Consent is tied to this server’s authenticated owner, connection and execution',
    expiresWithin: '15 days',
    eraseAccount: (userId) =>
      db().collection('mexerica_plan_status_approvals').deleteMany({ 'scope.userId': userId }),
    eraseTeam: (teamId) =>
      db()
        .collection('mexerica_plan_status_approvals')
        .deleteMany({ 'scope.teamId': sameTeam(teamId) }),
  },
]
