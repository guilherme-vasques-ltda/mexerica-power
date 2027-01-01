import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import Redis from 'ioredis'

import { useRedis } from '@/lib/test/doubles/redis'

import { changedInRun, lastChanges, noteChange } from './last-change'

const url = process.env.TEST_REDIS_URL
const real = url ? new Redis(url) : null
let redisOn = false
let session = 0

useRedis({
  redisEnabled: () => redisOn,
  withRedis: (op) => (real ? op(real as never) : Promise.resolve(null)),
})
afterAll(() => real?.disconnect())
beforeEach(() => {
  session++
})

const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 12, minute))
const active = (revision: number, epoch = 'one') => ({ state: 'active' as const, epoch, revision })

function cases() {
  test('only a newer state of the work is news', async () => {
    const id = `quiet-${String(Date.now())}-${String(session)}`
    const read = async () => (await lastChanges('team', [id, undefined]))[0]

    expect(await read()).toBeUndefined()
    noteChange('team', id, active(4), at(0))
    // An open conversation asks for the same state again, and a late push brings an older one.
    noteChange('team', id, active(4), at(12))
    noteChange('team', id, active(3), at(13))
    await Bun.sleep(redisOn ? 20 : 0)
    expect(await read()).toBe(at(0).toISOString())
    noteChange('team', id, active(5), at(14))
    await Bun.sleep(redisOn ? 20 : 0)
    expect(await read()).toBe(at(14).toISOString())
    noteChange('team', id, active(1, 'two'), at(15))
    await Bun.sleep(redisOn ? 20 : 0)
    expect(await read()).toBe(at(15).toISOString())
    expect((await lastChanges('other', [id]))[0]).toBeUndefined()
  })
}

describe('in memory', cases)
describe.skipIf(!real)('in Redis', () => {
  beforeEach(() => {
    redisOn = true
  })
  cases()
})

test('a turn that began after the last change is counted from its start', () => {
  const [early, late] = [at(0).toISOString(), at(30).toISOString()]

  expect(changedInRun(early, late)).toEqual({ changedAt: late })
  expect(changedInRun(late, early)).toEqual({ changedAt: late })
  expect(changedInRun(early, null)).toEqual({ changedAt: early })
  // Nothing was noted: the app says nothing, instead of guessing.
  expect(changedInRun(undefined, early)).toEqual({})
})
