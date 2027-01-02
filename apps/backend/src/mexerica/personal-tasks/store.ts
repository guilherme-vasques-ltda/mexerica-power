import { createHash, createHmac } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db, mongo, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { fenceRow } from '../team-data/fence'

import { capacity, conflict, notFound } from './errors'
import { linksForNote, linkTask } from './meeting-links'
import { apply, emptySnapshot, MAX_RECEIPTS, RECEIPT_WINDOW_MS } from './model'
import { recordPlan, weekPlan } from './week'

import type { Operation, RecordState, Result, Snapshot } from './model'
import type { WeekView } from './week'

export type Owner = { server: string; teamId: string; userId: string }
export type PersonalTasksRepository = {
  read: (key: string) => Promise<RecordState | null>
  commit: (
    owner: Owner,
    key: string,
    previousRev: number | undefined,
    next: RecordState,
    assertFresh: () => void,
  ) => Promise<boolean>
}

function ownerKey({ server, teamId, userId }: Owner) {
  return createHash('sha256')
    .update(JSON.stringify([server, teamId, userId]))
    .digest('hex')
}

type Stored = RecordState & { _id: string; userId: ObjectId; teamId: ObjectId }
const collection = () => db().collection<Stored>('mexerica_personal_tasks_v1')

export function setupPersonalTasksIndexes() {
  return collection().createIndexes([{ key: { teamId: 1 } }, { key: { userId: 1 } }])
}

export function eraseTeamPersonalTasks(teamId: string) {
  return collection().deleteMany({ teamId: new ObjectId(teamId) })
}

export async function eraseAccountPersonalTasks(userId: string) {
  const _id = new ObjectId(userId)

  await withTransaction(async (session) => {
    await users().updateOne({ _id }, { $set: { mexericaPersonalTasksClosed: true } }, { session })
    await collection().deleteMany({ userId: _id }, { session })
  })
}

export const mongoPersonalTasks: PersonalTasksRepository = {
  read: (key) =>
    collection().findOne(
      { _id: key },
      { projection: { _id: 0, userId: 0, teamId: 0 }, readConcern: { level: 'majority' } },
    ),
  async commit(owner, key, previousRev, next, assertFresh) {
    const userId = new ObjectId(owner.userId)
    const teamId = new ObjectId(owner.teamId)
    const record = { ...next, _id: key, userId, teamId }

    try {
      return await mongo.withSession((session) =>
        session.withTransaction(
          async () => {
            const active = { $exists: false } as const

            if (
              !(await fenceRow(
                users(),
                { _id: userId, deletedAt: active, mexericaPersonalTasksClosed: { $ne: true } },
                session,
              )) ||
              !(await fenceRow(
                teams(),
                {
                  _id: teamId,
                  deletedAt: active,
                  members: { $elemMatch: { userId, deletedAt: active } },
                },
                session,
              ))
            )
              return notFound()
            assertFresh()
            if (previousRev === undefined) {
              await collection().insertOne(record, { session })

              return true
            }

            const result = await collection().replaceOne(
              { _id: key, revision: previousRev },
              record,
              { session },
            )

            return result.matchedCount === 1
          },
          { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
        ),
      )
    } catch (error) {
      if (isDuplicateKey(error)) return false
      throw error
    }
  },
}

/** What the person may read of their stored list: never its receipts. */
const visible = ({ items, lists, revision, blocks, completionNotices }: Snapshot): Snapshot => ({
  items,
  lists,
  revision,
  ...(blocks?.length ? { blocks } : {}),
  ...(completionNotices?.length ? { completionNotices } : {}),
})

const issuedAt = (opId: string) => Number(opId.slice(0, 13))

export function createPersonalTasksService(
  repo: PersonalTasksRepository,
  secret: string,
  clock = Date.now,
) {
  return {
    async snapshot(owner: Owner): Promise<Snapshot> {
      return visible((await repo.read(ownerKey(owner))) ?? emptySnapshot())
    },
    async week(owner: Owner, view: WeekView) {
      const record = await repo.read(ownerKey(owner))

      return weekPlan(record?.items ?? [], record?.planLog, view, clock())
    },
    async meetingLinks(owner: Owner, noteId: string) {
      return linksForNote(await repo.read(ownerKey(owner)), noteId)
    },
    async apply(owner: Owner, command: Operation): Promise<Result & { snapshot: Snapshot }> {
      const issued = issuedAt(command.opId)
      const checkedNow = () => {
        const now = clock()

        if (issued < now - RECEIPT_WINDOW_MS || issued > now + 300_000)
          throw new AppError(
            409,
            'personal_tasks_expired',
            'This request expired. Reload and try again.',
          )

        return now
      }

      checkedNow()
      const key = ownerKey(owner)
      const fingerprint = createHmac('sha256', secret)
        .update(key)
        .update(JSON.stringify(command))
        .digest('hex')

      for (let attempt = 0; attempt < 8; attempt += 1) {
        const previous = await repo.read(key)
        const now = checkedNow()
        const earliest = now - RECEIPT_WINDOW_MS
        const receipts = (previous?.receipts ?? []).filter(
          (receipt) => issuedAt(receipt.opId) >= earliest,
        )
        const existing = receipts.find((receipt) => receipt.opId === command.opId)

        if (previous && existing) {
          if (existing.fingerprint !== fingerprint)
            throw new AppError(
              409,
              'personal_tasks_duplicate',
              'This request ID has already been used.',
            )

          return { ...existing.result, snapshot: visible(previous) }
        }
        let meetingLinks = previous?.meetingLinks

        if (command.kind === 'item.create' && command.meetingStep) {
          meetingLinks = linkTask(previous, command.meetingStep, command.id)
          if (!meetingLinks) {
            const snapshot = visible(previous ?? emptySnapshot())

            return { revision: snapshot.revision, snapshot }
          }
        }
        if (
          command.kind === 'item.create' &&
          previous?.meetingLinks?.some(({ taskId }) => taskId === command.id)
        )
          conflict()
        if (receipts.length >= MAX_RECEIPTS) capacity()

        const next = apply(previous ?? emptySnapshot(), command, now)
        // Kept in every receipt, so it never holds the list: thousands of copies would not fit.
        const result = { revision: next.revision }

        receipts.push({ opId: command.opId, fingerprint, result })

        const before = previous?.items ?? []
        const planLog = recordPlan(previous?.planLog, before, next.items, command, now)
        const record = { ...next, receipts, planLog, ...(meetingLinks ? { meetingLinks } : {}) }

        if (await repo.commit(owner, key, previous?.revision, record, checkedNow))
          return { ...result, snapshot: visible(next) }
      }

      throw new AppError(409, 'personal_tasks_busy', 'The list is busy. Retry the same operation.')
    },
  }
}
