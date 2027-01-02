// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, createHmac } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db, mongo, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { RECEIPT_WINDOW_MS } from '../personal-tasks/model'
import { fenceRow } from '../team-data/fence'

import { apply, capacity, emptySnapshot, MAX_RECEIPTS, notFound } from './model'

import type { Operation, RecordState, Result, Snapshot } from './model'
import type { ClientSession } from 'mongodb'

type Guard = (session: ClientSession) => Promise<void>
export type Owner = { server: string; teamId: string; userId: string }
export type PersonalPeopleRepository = {
  read: (key: string) => Promise<RecordState | null>
  commit: (
    owner: Owner,
    key: string,
    previousRev: number | undefined,
    next: RecordState,
    assertFresh: () => void,
    guard?: Guard,
  ) => Promise<boolean>
}

function ownerKey({ server, teamId, userId }: Owner) {
  return createHash('sha256')
    .update(JSON.stringify(['people', server, teamId, userId]))
    .digest('hex')
}

type Stored = RecordState & { _id: string; userId: ObjectId; teamId: ObjectId }
const collection = () => db().collection<Stored>('mexerica_personal_people_v1')

// A closed projection before matching. No name, year, note, history or contact channel leaves storage.
export async function hasPersonalDate(
  owner: Owner,
  label: string,
  personId: string | undefined,
  month: number,
  day: number,
) {
  const rows = await collection()
    .aggregate<{ found: boolean }>(
      [
        {
          $match: {
            _id: ownerKey(owner),
            userId: new ObjectId(owner.userId),
            teamId: new ObjectId(owner.teamId),
          },
        },
        {
          $project: {
            _id: 0,
            'people.dates.label': 1,
            'people.dates.month': 1,
            'people.dates.day': 1,
            ...(personId ? { 'people.id': 1 } : {}),
          },
        },
        { $unwind: '$people' },
        {
          $match: {
            ...(personId ? { 'people.id': personId } : {}),
            'people.dates': { $elemMatch: { label, month, day } },
          },
        },
        { $limit: 1 },
        { $project: { found: { $literal: true } } },
      ],
      { readConcern: { level: 'majority' } },
    )
    .next()

  return rows?.found === true
}

export function setupPersonalPeopleIndexes() {
  return collection().createIndexes([{ key: { teamId: 1 } }, { key: { userId: 1 } }])
}

export function eraseTeamPersonalPeople(teamId: string) {
  return collection().deleteMany({ teamId: new ObjectId(teamId) })
}

export async function eraseAccountPersonalPeople(userId: string) {
  const _id = new ObjectId(userId)

  await withTransaction(async (session) => {
    await users().updateOne({ _id }, { $set: { mexericaPersonalPeopleClosed: true } }, { session })
    await collection().deleteMany({ userId: _id }, { session })
  })
}

export const mongoPersonalPeople: PersonalPeopleRepository = {
  read: (key) =>
    collection().findOne(
      { _id: key },
      { projection: { _id: 0, userId: 0, teamId: 0 }, readConcern: { level: 'majority' } },
    ),
  async commit(owner, key, previousRev, next, assertFresh, guard) {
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
                { _id: userId, deletedAt: active, mexericaPersonalPeopleClosed: { $ne: true } },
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
              await guard?.(session)

              return true
            }

            const result = await collection().replaceOne(
              { _id: key, revision: previousRev },
              record,
              { session },
            )

            if (result.matchedCount) await guard?.(session)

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

const issuedAt = (opId: string) => Number(opId.slice(0, 13))

export function createPersonalPeopleService(
  repo: PersonalPeopleRepository,
  secret: string,
  clock = Date.now,
) {
  return {
    async snapshot(owner: Owner): Promise<Snapshot> {
      const { people, revision } = (await repo.read(ownerKey(owner))) ?? emptySnapshot()

      return { people, revision }
    },
    async apply(
      owner: Owner,
      command: Operation,
      checked?: { revision: number; guard: Guard },
    ): Promise<Result> {
      const issued = issuedAt(command.opId)
      const checkedNow = () => {
        const now = clock()

        if (issued < now - RECEIPT_WINDOW_MS || issued > now + 300_000)
          throw new AppError(
            409,
            'personal_people_expired',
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

        if (checked && (previous?.revision ?? 0) !== checked.revision) return notFound()
        const earliest = checkedNow() - RECEIPT_WINDOW_MS
        const receipts = (previous?.receipts ?? []).filter(
          (receipt) => issuedAt(receipt.opId) >= earliest,
        )
        const existing = receipts.find((receipt) => receipt.opId === command.opId)

        if (existing) {
          if (existing.fingerprint !== fingerprint)
            throw new AppError(
              409,
              'personal_people_duplicate',
              'This request ID has already been used.',
            )

          return existing.result
        }
        if (receipts.length >= MAX_RECEIPTS) capacity()

        const next = apply(previous ?? emptySnapshot(), command)
        const result = { revision: next.revision }

        receipts.push({ opId: command.opId, fingerprint, result })

        if (
          await repo.commit(
            owner,
            key,
            previous?.revision,
            { ...next, receipts },
            checkedNow,
            checked?.guard,
          )
        )
          return result
      }

      throw new AppError(409, 'personal_people_busy', 'People are busy. Retry the same operation.')
    },
  }
}
