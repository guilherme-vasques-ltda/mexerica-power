import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'

import { readOnce } from './reads'

/** One read answers both who a person is in the team and who else is in it. */
export const liveTeam = (teamId: string) =>
  readOnce(`team:${teamId.toLowerCase()}`, () =>
    teams().findOne({ _id: new ObjectId(teamId), deletedAt: { $exists: false } }),
  )
