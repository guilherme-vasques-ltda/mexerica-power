// What a person's departure from a team takes of their "só eu" project notes (MEP-501) and of
// their own project layouts (MEP-625). Kept apart so team removal reaches it without the notebooks.
import { db } from '@/lib/db'

import type { ClientSession } from 'mongodb'

type Epoch = { _id: string; teamId: string; userId: string; keyId: string; updatedAt: Date }
export const keyEpochs = () => db().collection<Epoch>('mexerica_project_note_keys')
export const epochId = (teamId: string, userId: string) => `${teamId}:${userId}`

/** A person who leaves the team takes their sealed notes with them: nobody else could open them. */
export async function dropSealedOnDeparture(
  teamId: string,
  userId: string,
  session?: ClientSession,
) {
  await db()
    .collection('mexerica_notebook_entries')
    .deleteMany({ teamId, authorId: userId, audience: 'me' }, { session })
  await keyEpochs().deleteOne({ _id: epochId(teamId, userId) }, { session })
}

/** A person who leaves the team takes their own layout of its projects (MEP-625). */
export async function dropAreaOnDeparture(teamId: string, userId: string, session?: ClientSession) {
  for (const name of ['mexerica_project_groups', 'mexerica_project_placements'])
    await db().collection(name).deleteMany({ teamId, userId }, { session })
}
