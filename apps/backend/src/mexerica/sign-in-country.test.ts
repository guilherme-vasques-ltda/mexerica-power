import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import type * as dbActual from '@/lib/db'

let updates: { collection: string; filter: unknown; update: unknown }[] = []
let failWith: Error | null = null

useDb({
  db: (() => ({
    collection: (name: string) => ({
      updateOne: async (filter: unknown, update: unknown) => {
        if (failWith) throw failWith
        updates.push({ collection: name, filter, update })

        return { modifiedCount: 1 }
      },
    }),
  })) as unknown as typeof dbActual.db,
})

const { recordSignInCountry } = await import('./sign-in-country')

const USER = new ObjectId().toHexString()
const NOW = Date.parse('2026-12-12T12:00:00Z')
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

beforeEach(() => {
  updates = []
  failWith = null
})

test('a sign-in with a country keeps the two letters on the account, and the country of the first one', async () => {
  await recordSignInCountry(USER, ago(5), 'BR', NOW)

  expect(updates).toHaveLength(1)
  expect(updates[0]?.collection).toBe('users')
  expect(updates[0]?.update).toEqual([
    { $set: { lastSignInCountry: 'BR', countryCode: { $ifNull: ['$countryCode', 'BR'] } } },
  ])
})

test('an older account only updates its latest country, never the sign-up one', async () => {
  await recordSignInCountry(USER, ago(60 * 24 * 30), 'PT', NOW)

  expect(updates[0]?.update).toEqual([{ $set: { lastSignInCountry: 'PT' } }])
})

test('nothing is written without a country, or for anything that is not two capital letters', async () => {
  await recordSignInCountry(USER, ago(5), undefined, NOW)
  await recordSignInCountry(USER, ago(5), '', NOW)
  await recordSignInCountry(USER, ago(5), 'br', NOW)
  await recordSignInCountry(USER, ago(5), '203.0.113.7', NOW)
  await recordSignInCountry('not-an-id', ago(5), 'BR', NOW)

  expect(updates).toEqual([])
})

test('a failed write never fails the sign-in', async () => {
  failWith = new Error('database down')

  await recordSignInCountry(USER, ago(5), 'BR', NOW)

  expect(updates).toEqual([])
})
