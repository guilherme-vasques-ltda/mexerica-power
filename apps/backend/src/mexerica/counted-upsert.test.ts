import { expect, test } from 'bun:test'
import { MongoServerError } from 'mongodb'

import { countedUpsert } from './counted-upsert'

const taken = () => new MongoServerError({ message: 'duplicate', code: 11000 })

test('counts a call, tries once more after a clash, and refuses when the row is full', async () => {
  let clashes = 1
  const write = () => (clashes-- > 0 ? Promise.reject(taken()) : Promise.resolve())

  expect(await countedUpsert(write)).toBe(true)
  clashes = 2
  expect(await countedUpsert(write)).toBe(false)
  const down = await countedUpsert(() => Promise.reject(new Error('down'))).catch(
    (error: unknown) => error,
  )

  expect(down).toEqual(new Error('down'))
})
