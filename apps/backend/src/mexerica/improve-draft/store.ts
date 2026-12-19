// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import type { ImproveDraftDoc } from './draft'

export const improveDrafts = () => db().collection<ImproveDraftDoc>('mexerica_improve_drafts')

export type ImproveDraftStore = {
  list(teamId: string, userId: string, sourceSessionId?: string): Promise<ImproveDraftDoc[]>
  get(teamId: string, userId: string, id: string): Promise<ImproveDraftDoc | null>
  insert(doc: ImproveDraftDoc): Promise<void>
  commitDecision(
    teamId: string,
    userId: string,
    id: string,
    expectedRevision: number,
    next: ImproveDraftDoc,
  ): Promise<ImproveDraftDoc | null>
}

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= improveDrafts()
    .createIndex(
      { teamId: 1, userId: 1, sourceSessionId: 1, createdAt: -1 },
      { name: 'mexerica_improve_drafts_owner_session' },
    )
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export const mongoImproveDraftStore: ImproveDraftStore = {
  async list(teamId, userId, sourceSessionId) {
    await ready()
    const filter = sourceSessionId ? { teamId, userId, sourceSessionId } : { teamId, userId }

    return improveDrafts().find(filter).sort({ createdAt: -1 }).limit(100).toArray()
  },
  async get(teamId, userId, id) {
    await ready()

    return improveDrafts().findOne({ _id: id, teamId, userId })
  },
  async insert(doc) {
    await ready()
    await improveDrafts().insertOne(doc)
  },
  async commitDecision(teamId, userId, id, expectedRevision, next) {
    await ready()

    return improveDrafts().findOneAndUpdate(
      { _id: id, teamId, userId, status: 'pending', revision: expectedRevision },
      {
        $set: {
          status: next.status,
          revision: next.revision,
          updatedAt: next.updatedAt,
          decidedAt: next.decidedAt,
        },
      },
      { returnDocument: 'after' },
    )
  },
}
