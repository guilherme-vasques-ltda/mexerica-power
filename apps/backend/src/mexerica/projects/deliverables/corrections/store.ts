// Where corrections are kept (MEP-2646). A decision is one atomic write over the state the person
// saw; the history only grows.
import { db } from '@/lib/db'

import { CORRECTION_LIMITS } from './schema'

import type { DeliverableSource } from '../schema'
import type { CorrectionDoc } from './schema'
import type { ClientSession } from 'mongodb'

export const corrections = () => db().collection<CorrectionDoc>('mexerica_deliverable_corrections')

export type CorrectionTarget = Pick<CorrectionDoc, 'teamId' | 'projectId' | 'deliverableId'>

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    corrections().createIndex(
      { teamId: 1, projectId: 1, status: 1, deliverableId: 1 },
      { name: 'mexerica_deliverable_corrections_open' },
    ),
    corrections().createIndex(
      { teamId: 1, projectId: 1, commentId: 1 },
      {
        name: 'mexerica_deliverable_corrections_comment',
        unique: true,
        partialFilterExpression: { commentId: { $exists: true } },
      },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** Saves a report, or answers the one already made with its id or from its comment. */
export async function insertCorrection(doc: CorrectionDoc): Promise<CorrectionDoc | null> {
  await ready()
  const { teamId, projectId, deliverableId } = doc

  try {
    await corrections().insertOne(doc)

    return doc
  } catch (error) {
    if (!isDuplicate(error)) throw error

    return corrections().findOne({
      teamId,
      projectId,
      deliverableId,
      $or: [{ _id: doc._id }, ...(doc.commentId ? [{ commentId: doc.commentId }] : [])],
    })
  }
}

export const listCorrections = (target: CorrectionTarget) =>
  corrections().find(target).sort({ 'history.0.at': -1, _id: 1 }).toArray()

export const getCorrection = (target: CorrectionTarget, id: string) =>
  corrections().findOne({ ...target, _id: id })

/** How many corrections each of these deliverables still has open. */
export async function openCorrections(teamId: string, projectId: string, ids: string[]) {
  const rows = await corrections()
    .aggregate<{ _id: string; open: number }>([
      { $match: { teamId, projectId, status: 'open', deliverableId: { $in: ids } } },
      { $group: { _id: '$deliverableId', open: { $sum: 1 } } },
    ])
    .toArray()

  return rows.map((row) => ({ deliverableId: row._id, open: row.open }))
}

/** Marks a version that may have fixed one open correction, or all of the deliverable's. */
export async function suggestVersion(
  target: CorrectionTarget & { _id?: string },
  revision: number,
  by: DeliverableSource,
  at: Date,
) {
  const event = { action: 'suggested' as const, revision, by, at }
  const result = await corrections().updateMany(
    {
      ...target,
      status: 'open',
      openedRevision: { $lte: revision },
      'candidate.revision': { $ne: revision },
      [`history.${String(CORRECTION_LIMITS.events - 1)}`]: { $exists: false },
    },
    { $set: { candidate: { revision, by, at } }, $push: { history: event } },
  )

  return result.modifiedCount
}

export const confirmCorrection = (
  target: CorrectionTarget,
  id: string,
  expectedSequence: number,
  revision: number,
  by: DeliverableSource,
  at: Date,
) =>
  corrections().findOneAndUpdate(
    { ...target, _id: id, status: 'open', sequence: expectedSequence },
    {
      $set: { status: 'confirmed', confirmation: { revision, userId: by.userId, at } },
      $push: { history: { action: 'confirmed', revision, by, at } },
      $inc: { sequence: 1 },
    },
    { returnDocument: 'after' },
  )

export const reopenCorrection = (
  target: CorrectionTarget,
  id: string,
  expectedSequence: number,
  revision: number,
  by: DeliverableSource,
  at: Date,
) =>
  corrections().findOneAndUpdate(
    { ...target, _id: id, status: 'confirmed', sequence: expectedSequence },
    {
      $set: { status: 'open' },
      $unset: { confirmation: '', candidate: '' },
      $push: { history: { action: 'reopened', revision, by, at } },
      $inc: { sequence: 1 },
    },
    { returnDocument: 'after' },
  )

export async function removeDeliverableCorrections(
  teamId: string,
  projectId: string,
  deliverableId: string,
  session: ClientSession,
) {
  await corrections().deleteMany({ teamId, projectId, deliverableId }, { session })
}

export async function removeProjectCorrections(
  teamId: string,
  projectId: string,
  session: ClientSession,
) {
  await corrections().deleteMany({ teamId, projectId }, { session })
}
