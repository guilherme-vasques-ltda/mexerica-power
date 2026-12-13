// What a person's departure from a team takes of their "só eu" project notes (MEP-501). Kept apart
// from the rest so team removal reaches it without importing the notebooks.
import { db } from '@/lib/db'

import type { ClientSession } from 'mongodb'

/** The last deletions of a key's notes, as when, which key and how many: never what they said. */
type Deletion = { at: Date; keyId: string; count: number }
type Epoch = {
  _id: string
  teamId: string
  userId: string
  keyId: string
  updatedAt: Date
  deletions?: Deletion[]
}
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
