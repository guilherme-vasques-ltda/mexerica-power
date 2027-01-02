import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import { removeProjectDeliverables } from './deliverables/store'

import type { ProjectDoc } from './schema'
import type { ClientSession } from 'mongodb'

export const projects = () => db().collection<ProjectDoc>('mexerica_projects')

export type ProjectChanges = Partial<
  Pick<
    ProjectDoc,
    | 'name'
    | 'repos'
    | 'instructions'
    | 'rules'
    | 'guidanceChanged'
    | 'talkJoined'
    | 'talkOpenedAt'
    | 'visibility'
    | 'memberIds'
  >
> & { category?: NonNullable<ProjectDoc['category']> | null; driveFolder?: string | null }

export type ProjectStore = {
  list(teamId: string): Promise<ProjectDoc[]>
  get(teamId: string, id: string): Promise<ProjectDoc | null>
  /** Saves a new project; false when its folder is taken in the team. */
  insert(doc: ProjectDoc, session?: ClientSession): Promise<boolean>
  /** Saves over `expectedRevision`; null when another change landed first. */
  update(
    teamId: string,
    id: string,
    expectedRevision: number,
    changes: ProjectChanges,
    now: Date,
  ): Promise<ProjectDoc | null>
  remove(teamId: string, id: string): Promise<boolean>
}

let indexes: Promise<unknown> | undefined

export function prepareProjectStore() {
  indexes ??= Promise.all([
    projects().createIndex(
      { teamId: 1, folder: 1 },
      { unique: true, name: 'mexerica_projects_folder' },
    ),
    projects().createIndex({ memberIds: 1 }, { name: 'mexerica_projects_members' }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export const mongoProjectStore: ProjectStore = {
  list: (teamId) => projects().find({ teamId }).sort({ createdAt: 1, _id: 1 }).limit(500).toArray(),
  get: (teamId, id) => projects().findOne({ _id: id, teamId }),
  async insert(doc, session) {
    await prepareProjectStore()
    // An insert with a duplicate folder would abort the entire transaction.
    if (
      session &&
      (await projects().findOne({ teamId: doc.teamId, folder: doc.folder }, { session }))
    )
      return false
    try {
      await projects().insertOne(doc, { session })

      return true
    } catch (error) {
      if (!session && error instanceof MongoServerError && error.code === 11000) return false
      throw error
    }
  },
  update: (teamId, id, expectedRevision, { category, driveFolder, ...changes }, now) =>
    projects().findOneAndUpdate(
      { _id: id, teamId, revision: expectedRevision },
      {
        $set: {
          ...changes,
          ...(category != null ? { category } : {}),
          ...(driveFolder != null ? { driveFolder } : {}),
          updatedAt: now,
        },
        ...(category === null || driveFolder !== undefined
          ? {
              $unset: {
                ...(category === null ? { category: '' as const } : {}),
                ...(driveFolder === null ? { driveFolder: '' as const } : {}),
                // One folder at a time: a team folder chosen by hand takes the own one's place.
                ...(driveFolder != null ? { personalDriveFolder: '' as const } : {}),
              },
            }
          : {}),
        $inc: { revision: 1 },
      },
      { returnDocument: 'after' },
    ),
  async remove(teamId, id) {
    const gone = (await projects().deleteOne({ _id: id, teamId })).deletedCount > 0

    await removeProjectDeliverables(teamId, id)

    return gone
  },
}
