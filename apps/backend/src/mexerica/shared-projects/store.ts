// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'
import { dropAreaOnDeparture, dropSealedOnDeparture } from '@/mexerica/projects/sealed-departure'

import type { ClientSession, ObjectId } from 'mongodb'

export type Grant = { id: string; role: 'reader' | 'editor' }
export type Content = { name: string; note: string; decisions: string[] }
export type SharedProject = Content & {
  _id: ObjectId
  teamId: string
  ownerId: string
  revision: number
  grants: Grant[]
}

export const sharedProjects = () => db().collection<SharedProject>('mexerica_shared_projects')

let indexes: Promise<unknown> | undefined

export async function ensureProjectIndexes() {
  indexes ??= Promise.all([
    sharedProjects().createIndex({ teamId: 1, ownerId: 1 }),
    sharedProjects().createIndex({ teamId: 1, 'grants.id': 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })
  await indexes
}

// The departing owner's copy stays private. A later invitation restores no
// collaborators. Account erasure, in contrast, removes the owner's copy too.
export async function revokeProjectMembership(
  teamId: string,
  userId: string,
  session: ClientSession,
) {
  await dropSealedOnDeparture(teamId, userId, session)
  await dropAreaOnDeparture(teamId, userId, session)
  const team = teamId.toLowerCase()
  const actor = userId.toLowerCase()

  await sharedProjects().updateMany(
    { teamId: team, ownerId: actor },
    {
      $set: { grants: [] },
      $inc: { revision: 1 },
    },
    { session },
  )
  await sharedProjects().updateMany(
    { teamId: team, 'grants.id': actor },
    {
      $pull: { grants: { id: actor } },
      $inc: { revision: 1 },
    },
    { session },
  )
}
