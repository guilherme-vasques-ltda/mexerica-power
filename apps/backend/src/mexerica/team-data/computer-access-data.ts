// One-off chat approvals for a computer (MEP-393), for the registry.
import { db } from '@/lib/db'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

export const COMPUTER_ACCESS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_computer_access_grants',
    holds: 'One-off approvals the owner gave in a conversation for a computer',
    exported: false,
    why: 'A grant belongs to one conversation; migrated data must not carry it',
    eraseAccount: (userId) =>
      collection('mexerica_computer_access_grants').deleteMany({ ownerUserId: userId }),
  },
]
