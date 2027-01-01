import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'

import type { ClientSession } from 'mongodb'

export async function prepareTeamDeletion(
  teamId: string,
  stopTeamTurns: (teamId: string) => Promise<void>,
) {
  await stopTeamTurns(teamId)
}

/**
 * Writes to the team inside the caller's transaction, so nothing that can be paid starts beside its
 * deletion: one of the two waits and sees the other. Null when the team is gone.
 */
export async function claimLivingTeam(teamId: string, session: ClientSession) {
  if (!ObjectId.isValid(teamId)) return null

  return teams().findOneAndUpdate(
    { _id: new ObjectId(teamId), deletedAt: { $exists: false } },
    { $set: { updatedAt: new Date() } },
    { session, returnDocument: 'after', projection: { members: 1 } },
  )
}
