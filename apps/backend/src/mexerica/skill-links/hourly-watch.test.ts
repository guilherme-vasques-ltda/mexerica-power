import { expect, test } from 'bun:test'

import { leaseCheck } from './hourly-watch'

import type { Collection } from 'mongodb'

type Check = { _id: string; checkedAt: Date }

test('leases a source when it is new or due, and not again within six hours', async () => {
  let row: Check | null = null
  const checks = {
    findOneAndUpdate: (filter: { checkedAt: { $lt: Date } }, change: { $set: Partial<Check> }) => {
      const previous = row && row.checkedAt < filter.checkedAt.$lt ? row : null

      if (previous) row = { ...previous, ...change.$set }

      return Promise.resolve(previous)
    },
    insertOne: (first: Check) => {
      if (row) return Promise.reject(new Error('duplicate'))
      row = first

      return Promise.resolve()
    },
  } as unknown as Collection<Check>
  const at = (hour: number) =>
    leaseCheck(checks, { _id: 'a', checkedAt: new Date(Date.UTC(2026, 0, 1, hour)) })

  expect(await at(0)).not.toBeNull()
  expect(await at(5)).toBeNull()
  expect((await at(6))?.checkedAt).toEqual(new Date(Date.UTC(2026, 0, 1, 0)))
  expect(await at(7)).toBeNull()
})
