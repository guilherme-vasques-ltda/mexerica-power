import { db, withTransaction } from '@/lib/db'
import { bindQuoteVersion, reserveQuoteVersion } from '@/mexerica/item-jobs/quote-origin'

import type { QuoteWriter } from '@/mexerica/item-jobs/quote-origin'

import { removeDeliverableComments, removeProjectComments } from './comments/store'
import { removeDeliverableCorrections, removeProjectCorrections } from './corrections/store'
import {
  getVersion,
  listVersions,
  recordVersion,
  removeDeliverableVersions,
  removeProjectVersions,
} from './history'
import { DELIVERABLE_TRASH_DAYS } from './schema'

import type { DeliverableVersionDoc, DeliverableVersionSummary } from './history'
import type { DeliverableDoc, DeliverableSource, ListDeliverables } from './schema'

export const deliverables = () => db().collection<DeliverableDoc>('mexerica_project_deliverables')

export type DeliverableSummary = Omit<DeliverableDoc, 'content'>
export type DeliverableChanges = Partial<
  Pick<
    DeliverableDoc,
    'kind' | 'title' | 'folder' | 'status' | 'content' | 'link' | 'textChangedAt'
  >
>

export type DeliverableStore = {
  /** Without the text: a list never carries up to 500 × 200 KB. */
  list(teamId: string, projectId: string, filter: ListDeliverables): Promise<DeliverableSummary[]>
  get(teamId: string, projectId: string, id: string): Promise<DeliverableDoc | null>
  count(teamId: string, projectId: string): Promise<number>
  insert(doc: DeliverableDoc, quote?: QuoteWriter): Promise<boolean | void>
  /** Saves over `expectedRevision`, keeping the save as a version by `author`; null when another
   *  change landed first. */
  update(
    teamId: string,
    projectId: string,
    id: string,
    expectedRevision: number,
    changes: DeliverableChanges,
    now: Date,
    author: DeliverableSource,
  ): Promise<DeliverableDoc | null>
  /** Moves it to the trash, comments and versions kept; false when another change landed first. */
  trash(
    teamId: string,
    projectId: string,
    id: string,
    expectedRevision: number,
    userId: string,
    now: Date,
  ): Promise<boolean>
  listTrash(teamId: string, projectId: string): Promise<DeliverableSummary[]>
  getTrashed(teamId: string, projectId: string, id: string): Promise<DeliverableDoc | null>
  restore(teamId: string, projectId: string, id: string): Promise<DeliverableDoc | null>
  /** Deletes a trashed deliverable for good, with its comments and versions. */
  purge(teamId: string, projectId: string, id: string): Promise<boolean>
  versions(teamId: string, projectId: string, id: string): Promise<DeliverableVersionSummary[]>
  version(
    teamId: string,
    projectId: string,
    id: string,
    revision: number,
  ): Promise<DeliverableVersionDoc | null>
}

const live = { deletedAt: { $exists: false } }
const trashed = { deletedAt: { $exists: true } }
const DAY_MS = 86_400_000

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
    deliverables().createIndex(
      { purgeAfter: 1 },
      { name: 'mexerica_project_deliverables_trash', partialFilterExpression: trashed },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function purgeOne(teamId: string, projectId: string, id: string, due?: Date) {
  let purged = false

  await withTransaction(async (session) => {
    const match = {
      _id: id,
      teamId,
      projectId,
      ...trashed,
      ...(due && { purgeAfter: { $lte: due } }),
    }

    purged = (await deliverables().deleteOne(match, { session })).deletedCount > 0
    if (!purged) return
    await removeDeliverableComments(teamId, projectId, id, session)
    await removeDeliverableCorrections(teamId, projectId, id, session)
    await removeDeliverableVersions(teamId, projectId, id, session)
  })

  return purged
}

export const mongoDeliverableStore: DeliverableStore = {
  list: (teamId, projectId, filter) =>
    deliverables()
      .find(
        {
          teamId,
          projectId,
          ...live,
          ...(filter.kind ? { kind: filter.kind } : {}),
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.folder ? { folder: new RegExp(`^${escape(filter.folder)}(?:/|$)`, 'u') } : {}),
        },
        { projection: { content: 0 } },
      )
      .sort({ folder: 1, title: 1, _id: 1 })
      .toArray(),
  get: (teamId, projectId, id) => deliverables().findOne({ _id: id, teamId, projectId, ...live }),
  count: (teamId, projectId) => deliverables().countDocuments({ teamId, projectId, ...live }),
  async insert(doc, quote) {
    await ready()
    let inserted = false

    await withTransaction(async (session) => {
      inserted = false
      const row = quote ? await reserveQuoteVersion(quote, doc.projectId, session) : null

      if (quote && !row) return
      await deliverables().insertOne(doc, { session })
      const version = await recordVersion(doc, doc.source, session)

      if (row) await bindQuoteVersion(row, version, session)
      inserted = true
    })

    return inserted
  },
  async update(teamId, projectId, id, expectedRevision, changes, now, author) {
    let saved: DeliverableDoc | null = null

    await withTransaction(async (session) => {
      const before = await deliverables().findOneAndUpdate(
        { _id: id, teamId, projectId, revision: expectedRevision, ...live },
        { $set: { ...changes, updatedAt: now }, $inc: { revision: 1 } },
        { returnDocument: 'before', session },
      )

      saved = before && { ...before, ...changes, updatedAt: now, revision: before.revision + 1 }
      if (before && saved) await recordVersion(saved, author, session, before)
    })

    return saved
  },
  async trash(teamId, projectId, id, expectedRevision, userId, now) {
    await ready()
    const moved = await deliverables().updateOne(
      { _id: id, teamId, projectId, revision: expectedRevision, ...live },
      {
        $set: {
          deletedAt: now,
          deletedBy: userId,
          purgeAfter: new Date(now.getTime() + DELIVERABLE_TRASH_DAYS * DAY_MS),
        },
      },
    )

    return moved.modifiedCount > 0
  },
  listTrash: (teamId, projectId) =>
    deliverables()
      .find({ teamId, projectId, ...trashed }, { projection: { content: 0 } })
      .sort({ deletedAt: -1, _id: 1 })
      .toArray(),
  getTrashed: (teamId, projectId, id) =>
    deliverables().findOne({ _id: id, teamId, projectId, ...trashed }),
  restore: (teamId, projectId, id) =>
    deliverables().findOneAndUpdate(
      { _id: id, teamId, projectId, ...trashed },
      { $unset: { deletedAt: '', deletedBy: '', purgeAfter: '' } },
      { returnDocument: 'after' },
    ),
  purge: (teamId, projectId, id) => purgeOne(teamId, projectId, id),
  versions: (teamId, projectId, id) => listVersions(teamId, projectId, id),
  version: (teamId, projectId, id, revision) => getVersion(teamId, projectId, id, revision),
}

/** Deletes for good what has waited its time in the trash, a batch at a time. */
export async function purgeExpiredDeliverables(now: Date, limit = 200) {
  const due = await deliverables()
    .find(
      { ...trashed, purgeAfter: { $lte: now } },
      { projection: { _id: 1, teamId: 1, projectId: 1 } },
    )
    .limit(limit)
    .toArray()
  let purged = 0

  for (const row of due) if (await purgeOne(row.teamId, row.projectId, row._id, now)) purged++

  return purged
}

/** A deleted project takes its deliverables, their comments and their versions with it. */
export async function removeProjectDeliverables(teamId: string, projectId: string) {
  await withTransaction(async (session) => {
    await deliverables().deleteMany({ teamId, projectId }, { session })
    await removeProjectComments(teamId, projectId, session)
    await removeProjectCorrections(teamId, projectId, session)
    await removeProjectVersions(teamId, projectId, session)
  })
}
