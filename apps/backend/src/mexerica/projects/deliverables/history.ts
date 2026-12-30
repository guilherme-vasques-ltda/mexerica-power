// The saved versions of each deliverable (MEP-1307): every save keeps the whole deliverable as it
// was saved and who saved it, so a person can compare and bring an older text back. Written in
// the same transaction as the save; the oldest go once a deliverable passes its limits.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import { DELIVERABLE_HISTORY } from './schema'

import type { DeliverableDoc, DeliverableSource } from './schema'
import type { ClientSession } from 'mongodb'

export type DeliverableVersionDoc = Pick<
  DeliverableDoc,
  'teamId' | 'projectId' | 'kind' | 'title' | 'folder' | 'status' | 'content' | 'link'
> & {
  _id: string
  deliverableId: string
  revision: number
  author: DeliverableSource
  bytes: number
  approval?: { id: string; userId: string; at: string }
  createdAt: Date
}

export type DeliverableVersionSummary = Omit<DeliverableVersionDoc, 'content'>

export const deliverableVersions = () =>
  db().collection<DeliverableVersionDoc>('mexerica_deliverable_versions')

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    deliverableVersions().createIndex(
      { teamId: 1, projectId: 1, deliverableId: 1, revision: -1 },
      { name: 'mexerica_deliverable_versions_deliverable', unique: true },
    ),
    deliverableVersions().createIndex(
      { 'author.userId': 1 },
      { name: 'mexerica_deliverable_versions_author' },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const versionOf = (doc: DeliverableDoc, author: DeliverableSource): DeliverableVersionDoc => ({
  _id: randomUUID(),
  teamId: doc.teamId,
  projectId: doc.projectId,
  deliverableId: doc._id,
  revision: doc.revision,
  kind: doc.kind,
  title: doc.title,
  folder: doc.folder,
  status: doc.status,
  content: doc.content,
  link: doc.link,
  author,
  bytes: Buffer.byteLength(doc.content, 'utf8') + Buffer.byteLength(doc.title, 'utf8'),
  createdAt: doc.updatedAt,
})

/** Keeps `saved` as a version; `before` too when the deliverable has none yet (saved before the
 *  history existed). The newest always stays; past the limits the oldest go. */
export async function recordVersion(
  saved: DeliverableDoc,
  author: DeliverableSource,
  session: ClientSession,
  before?: DeliverableDoc,
) {
  await ready()
  const match = { teamId: saved.teamId, projectId: saved.projectId, deliverableId: saved._id }

  if (before && !(await deliverableVersions().countDocuments(match, { limit: 1, session })))
    await deliverableVersions().insertOne(versionOf(before, before.source), { session })
  const version = versionOf(saved, author)

  await deliverableVersions().insertOne(version, { session })
  const kept = await deliverableVersions()
    .find(match, { projection: { revision: 1, bytes: 1 }, session })
    .sort({ revision: -1 })
    .toArray()
  let used = 0
  const cut = kept.find((row, index) => {
    used += row.bytes

    return index > 0 && (index >= DELIVERABLE_HISTORY.versions || used > DELIVERABLE_HISTORY.bytes)
  })

  if (cut)
    await deliverableVersions().deleteMany(
      { ...match, revision: { $lte: cut.revision } },
      { session },
    )

  return version
}

export const listVersions = (teamId: string, projectId: string, deliverableId: string) =>
  deliverableVersions()
    .find({ teamId, projectId, deliverableId }, { projection: { content: 0 } })
    .sort({ revision: -1 })
    .toArray() as Promise<DeliverableVersionSummary[]>

export const getVersion = (
  teamId: string,
  projectId: string,
  deliverableId: string,
  revision: number,
) => deliverableVersions().findOne({ teamId, projectId, deliverableId, revision })

export async function removeDeliverableVersions(
  teamId: string,
  projectId: string,
  deliverableId: string,
  session: ClientSession,
) {
  await deliverableVersions().deleteMany({ teamId, projectId, deliverableId }, { session })
}

export async function removeProjectVersions(
  teamId: string,
  projectId: string,
  session: ClientSession,
) {
  await deliverableVersions().deleteMany({ teamId, projectId }, { session })
}
