// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, createHmac } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db, mongo, withTransaction } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { fenceRow } from '../team-data/fence'

import {
  capacity,
  conflict,
  duplicate,
  expired,
  gone,
  literalPattern,
  MAX_NOTES,
  MAX_RESULTS,
  notFound,
  PREVIEW_LENGTH,
  RECEIPT_WINDOW_MS,
} from './model'

import type { Fields, Note, Operation, Result, Summary } from './model'
import type { ClientSession } from 'mongodb'

export type Owner = { server: string; teamId: string; userId: string }

type Stored = Fields & {
  _id: string
  owner: string
  noteId: string
  userId: ObjectId
  teamId: ObjectId
  rev: number
  createdAt: Date
  updatedAt: Date
  lastOp: { opId: string; fingerprint: string }
}

const collection = () => db().collection<Stored>('mexerica_personal_notes_v1')

export async function ownsPersonalNote(owner: Owner, id: string): Promise<boolean> {
  return Boolean(
    await collection().findOne(
      { _id: `${ownerKey(owner)}:${id}` },
      { projection: { _id: 1 }, readConcern: { level: 'majority' } },
    ),
  )
}

export function ownerKey({ server, teamId, userId }: Owner) {
  return createHash('sha256')
    .update(JSON.stringify(['notes', server, teamId, userId]))
    .digest('hex')
}

export function setupPersonalNotesIndexes() {
  return collection().createIndexes([
    { key: { owner: 1, updatedAt: -1 } },
    { key: { teamId: 1 } },
    { key: { userId: 1 } },
  ])
}

export function eraseTeamPersonalNotes(teamId: string) {
  return collection().deleteMany({ teamId: new ObjectId(teamId) })
}

export async function eraseAccountPersonalNotes(userId: string) {
  const _id = new ObjectId(userId)

  await withTransaction(async (session) => {
    await users().updateOne({ _id }, { $set: { mexericaPersonalNotesClosed: true } }, { session })
    await collection().deleteMany({ userId: _id }, { session })
  })
}

const summaryProjection = {
  _id: 0,
  id: '$noteId',
  rev: 1,
  title: 1,
  category: 1,
  color: { $ifNull: ['$color', ''] },
  pinned: { $ifNull: ['$pinned', false] },
  archived: { $ifNull: ['$archived', false] },
  preview: { $substrCP: ['$body', 0, PREVIEW_LENGTH] },
  createdAt: { $dateToString: { date: '$createdAt' } },
  updatedAt: { $dateToString: { date: '$updatedAt' } },
}

async function ownerActive(owner: Owner, session: ClientSession) {
  const userId = new ObjectId(owner.userId)
  const teamId = new ObjectId(owner.teamId)
  const active = { $exists: false } as const

  return (
    (await fenceRow(
      users(),
      { _id: userId, deletedAt: active, mexericaPersonalNotesClosed: { $ne: true } },
      session,
    )) &&
    (await fenceRow(
      teams(),
      { _id: teamId, deletedAt: active, members: { $elemMatch: { userId, deletedAt: active } } },
      session,
    ))
  )
}

const issuedAt = (opId: string) => Number(opId.slice(0, 13))

export function createPersonalNotesService(secret: string, clock = Date.now) {
  const fresh = (opId: string) => {
    const now = clock()
    const issued = issuedAt(opId)

    if (issued < now - RECEIPT_WINDOW_MS || issued > now + 300_000) expired()

    return now
  }

  return {
    /** The owner uses these category names in the automation's scope picker. */
    activeCategories(owner: Owner): Promise<string[]> {
      return collection().distinct('category', { owner: ownerKey(owner), archived: { $ne: true } })
    },
    /** Apply the category before projecting, ordering and limiting what leaves Notes. */
    scheduledRead(owner: Owner, category: string | null, limit: number) {
      return collection()
        .aggregate<Pick<Note, 'title' | 'body' | 'category'>>(
          [
            {
              $match: {
                owner: ownerKey(owner),
                archived: { $ne: true },
                ...(category === null ? {} : { category }),
              },
            },
            { $project: { _id: 0, title: 1, body: 1, category: 1 } },
            { $sort: { title: 1, category: 1, body: 1 } },
            { $limit: limit },
          ],
          { readConcern: { level: 'majority' } },
        )
        .toArray()
    },
    list(owner: Owner): Promise<Summary[]> {
      return collection()
        .aggregate<Summary>(
          [
            { $match: { owner: ownerKey(owner) } },
            { $sort: { updatedAt: -1, noteId: 1 } },
            { $project: summaryProjection },
          ],
          { readConcern: { level: 'majority' } },
        )
        .toArray()
    },
    async read(owner: Owner, id: string): Promise<Note> {
      const row = await collection().findOne(
        { _id: `${ownerKey(owner)}:${id}` },
        { readConcern: { level: 'majority' } },
      )

      if (!row) return gone()

      return {
        id: row.noteId,
        rev: row.rev,
        title: row.title,
        body: row.body,
        category: row.category,
        color: row.color ?? '',
        pinned: row.pinned ?? false,
        archived: row.archived ?? false,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }
    },
    search,
    async apply(
      owner: Owner,
      command: Operation,
      guard?: (session: ClientSession) => Promise<void>,
    ): Promise<Result> {
      fresh(command.opId)
      const key = ownerKey(owner)
      const _id = `${key}:${command.id}`
      const fingerprint = createHmac('sha256', secret)
        .update(key)
        .update(JSON.stringify(command))
        .digest('hex')

      return mongo.withSession((session) =>
        session.withTransaction(
          async (): Promise<Result> => {
            if (!(await ownerActive(owner, session))) return notFound()
            const now = new Date(fresh(command.opId))
            const row = await collection().findOne({ _id }, { session })

            if (row?.lastOp.opId === command.opId) {
              if (row.lastOp.fingerprint !== fingerprint) duplicate()

              return { id: command.id, rev: row.rev }
            }
            const lastOp = { opId: command.opId, fingerprint }

            if (command.kind === 'note.create') {
              await guard?.(session)
              if (row) conflict()
              if ((await collection().countDocuments({ owner: key }, { session })) >= MAX_NOTES)
                capacity()
              await collection().insertOne(
                {
                  ...command.fields,
                  _id,
                  owner: key,
                  noteId: command.id,
                  userId: new ObjectId(owner.userId),
                  teamId: new ObjectId(owner.teamId),
                  rev: 1,
                  createdAt: now,
                  updatedAt: now,
                  lastOp,
                },
                { session },
              )

              return { id: command.id, rev: 1 }
            }
            if (!row) return gone()
            if (row.rev !== command.baseRev) conflict()
            if (command.kind === 'note.delete') {
              await collection().deleteOne({ _id, rev: command.baseRev }, { session })

              return { id: command.id, rev: null }
            }
            const rev = row.rev + 1

            await collection().updateOne(
              { _id, rev: command.baseRev },
              { $set: { ...command.fields, rev, updatedAt: now, lastOp } },
              { session },
            )

            return { id: command.id, rev }
          },
          { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
        ),
      )
    },
  }
}

// Only a bounded, filtered tool query needs a body to locate and check an excerpt.
function search(
  owner: Owner,
  query: string,
  chat?: { patterns: RegExp[]; limit: number },
): Promise<(Summary & { body?: string })[]> {
  const filters = (chat?.patterns ?? [literalPattern(query)]).map((word) => ({
    $or: [{ title: word }, { body: word }, { category: word }],
  }))
  const project = chat
    ? {
        ...summaryProjection,
        preview: { $literal: '' },
        ...(filters.length ? { body: 1 } : {}),
      }
    : summaryProjection

  return collection()
    .aggregate<Summary & { body?: string }>(
      [
        {
          $match: {
            owner: ownerKey(owner),
            ...(chat ? { archived: { $ne: true } } : {}),
            ...(filters.length ? { $and: filters } : {}),
          },
        },
        { $sort: { updatedAt: -1, noteId: 1 } },
        { $limit: chat?.limit ?? MAX_RESULTS },
        { $project: project },
      ],
      { readConcern: { level: 'majority' } },
    )
    .toArray()
}
