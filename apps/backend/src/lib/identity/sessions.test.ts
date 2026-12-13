// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'

import { createUserSession, findLiveSession } from '@/lib/identity/sessions'
import { useDb } from '@/lib/test/doubles/db'

import type { UserSessionDoc } from '@/lib/identity/sessions'

const DAY_MS = 24 * 60 * 60 * 1000
const START = new Date('2026-01-01T00:00:00Z')
const rows: UserSessionDoc[] = []
const at = (days: number) => new Date(START.getTime() + days * DAY_MS)

useDb({
  db: () => ({
    collection: () => ({
      insertOne: async (doc: UserSessionDoc) => {
        rows.push(doc)
      },
      findOne: async (filter: { secretHash: string; expiresAt: { $gt: Date } }) =>
        rows.find(
          (doc) =>
            doc.secretHash === filter.secretHash &&
            doc.expiresAt.getTime() > filter.expiresAt.$gt.getTime(),
        ) ?? null,
      updateOne: async (filter: { _id: unknown }, update: { $set: Partial<UserSessionDoc> }) => {
        const doc = rows.find((row) => row._id === filter._id)

        if (doc) Object.assign(doc, update.$set)

        return { modifiedCount: doc ? 1 : 0 }
      },
    }),
  }),
})

beforeEach(() => {
  rows.length = 0
  setSystemTime(START)
})
afterEach(() => setSystemTime())

/** Uses the session at `days` after sign-in, letting the best-effort touch land. */
async function useAt(token: string, days: number) {
  setSystemTime(at(days))
  const doc = await findLiveSession(token)

  await Promise.resolve()

  return doc
}

// Mexerica keeps the 14-day idle window and the 30-day cap after sign-in.
test('a new session lasts 14 days unused', async () => {
  await createUserSession('u1')

  expect(rows[0]!.expiresAt).toEqual(at(14))
})

test('each use pushes expiry back, up to 30 days after sign-in', async () => {
  const token = await createUserSession('u1')

  for (const day of [5, 12, 20, 25, 29]) {
    expect(await useAt(token, day)).not.toBeNull()
    expect(rows[0]!.expiresAt).toEqual(at(Math.min(day + 14, 30)))
  }
  expect(await useAt(token, 30)).toBeNull()
})

test('a session unused for 14 days ends, even after earlier use', async () => {
  const token = await createUserSession('u1')

  expect(await useAt(token, 10)).not.toBeNull()
  expect(await useAt(token, 23.9)).not.toBeNull()
  expect(await useAt(token, 40)).toBeNull()
})

test('a session never used after sign-in ends 14 days later', async () => {
  const token = await createUserSession('u1')

  expect(await useAt(token, 14)).toBeNull()
})

test('uses within a minute of the last one do not rewrite expiry', async () => {
  const token = await createUserSession('u1')

  setSystemTime(new Date(START.getTime() + 30_000))
  await findLiveSession(token)
  await Promise.resolve()
  expect(rows[0]!.expiresAt).toEqual(at(14))
})

test('a lookup without touch leaves expiry as it was', async () => {
  const token = await createUserSession('u1')

  setSystemTime(at(10))
  expect(await findLiveSession(token, false)).not.toBeNull()
  await Promise.resolve()
  expect(rows[0]!.expiresAt).toEqual(at(14))
})
