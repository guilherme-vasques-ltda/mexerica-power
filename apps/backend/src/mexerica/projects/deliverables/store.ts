import { db, withTransaction } from '@/lib/db'

import { removeDeliverableComments, removeProjectComments } from './comments/store'

import type { DeliverableDoc, ListDeliverables } from './schema'

export const deliverables = () => db().collection<DeliverableDoc>('mexerica_project_deliverables')

export type DeliverableSummary = Omit<DeliverableDoc, 'content'>
export type DeliverableChanges = Partial<
  Pick<DeliverableDoc, 'kind' | 'title' | 'folder' | 'status' | 'content' | 'link'>
>

export type DeliverableStore = {
  /** Without the text: a list never carries up to 500 × 200 KB. */
  list(teamId: string, projectId: string, filter: ListDeliverables): Promise<DeliverableSummary[]>
  get(teamId: string, projectId: string, id: string): Promise<DeliverableDoc | null>
  count(teamId: string, projectId: string): Promise<number>
  insert(doc: DeliverableDoc): Promise<void>
  /** Saves over `expectedRevision`; null when another change landed first. */
  update(
    teamId: string,
    projectId: string,
    id: string,
    expectedRevision: number,
    changes: DeliverableChanges,
    now: Date,
  ): Promise<DeliverableDoc | null>
  remove(teamId: string, projectId: string, id: string, expectedRevision: number): Promise<boolean>
}

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    deliverables().createIndex(
      { teamId: 1, projectId: 1, folder: 1, title: 1 },
      { name: 'mexerica_project_deliverables_project' },
    ),
    deliverables().createIndex(
      { 'source.userId': 1 },
      { name: 'mexerica_project_deliverables_author' },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const mongoDeliverableStore: DeliverableStore = {
  list: (teamId, projectId, filter) =>
    deliverables()
      .find(
        {
          teamId,
          projectId,
          ...(filter.kind ? { kind: filter.kind } : {}),
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.folder ? { folder: new RegExp(`^${escape(filter.folder)}(?:/|$)`, 'u') } : {}),
        },
        { projection: { content: 0 } },
      )
      .sort({ folder: 1, title: 1, _id: 1 })
      .toArray(),
  get: (teamId, projectId, id) => deliverables().findOne({ _id: id, teamId, projectId }),
  count: (teamId, projectId) => deliverables().countDocuments({ teamId, projectId }),
  async insert(doc) {
    await ready()
    await deliverables().insertOne(doc)
  },
  update: (teamId, projectId, id, expectedRevision, changes, now) =>
    deliverables().findOneAndUpdate(
      { _id: id, teamId, projectId, revision: expectedRevision },
      { $set: { ...changes, updatedAt: now }, $inc: { revision: 1 } },
      { returnDocument: 'after' },
    ),
  async remove(teamId, projectId, id, expectedRevision) {
    const match = { _id: id, teamId, projectId, revision: expectedRevision }
    let removed = false

    await withTransaction(async (session) => {
      removed = (await deliverables().deleteOne(match, { session })).deletedCount > 0
      if (removed) await removeDeliverableComments(teamId, projectId, id, session)
    })

    return removed
  },
}

/** A deleted project takes its deliverables, and their comments, with it. */
export async function removeProjectDeliverables(teamId: string, projectId: string) {
  await withTransaction(async (session) => {
    await deliverables().deleteMany({ teamId, projectId }, { session })
    await removeProjectComments(teamId, projectId, session)
  })
}
