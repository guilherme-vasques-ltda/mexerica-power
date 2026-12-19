// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set (MEP-1266).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { stampTraceRetention } from './retention'

const DAY = 86_400_000
const tag = `retention-${String(Date.now())}`
const events = () => db().collection<Record<string, unknown>>('agent_trace_events')
const payloads = () => db().collection<Record<string, unknown>>('agent_trace_payloads')

describe.skipIf(!process.env.TEST_MONGODB_URI)('retention of old AI run records', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await events().deleteMany({ tag })
    await payloads().deleteMany({ tag })
    await closeDb()
  })

  test('records without a deadline get their own time plus the period; others keep theirs', async () => {
    const ts = new Date('2099-01-01T00:00:00Z')
    const set = new Date('2199-01-01T00:00:00Z')

    await events().insertMany([
      { _id: `${tag}-old` as never, tag, ts },
      { _id: `${tag}-set` as never, tag, ts, expiresAt: set },
    ])
    await payloads().insertOne({ _id: `${tag}-old:0` as never, tag, ts, eventId: `${tag}-old` })

    expect(await stampTraceRetention(0)).toBe(0)
    expect((await events().findOne({ _id: `${tag}-old` as never }))?.expiresAt).toBeUndefined()
    expect(await stampTraceRetention(30)).toBeGreaterThanOrEqual(2)
    const expected = new Date(ts.getTime() + 30 * DAY)

    expect((await events().findOne({ _id: `${tag}-old` as never }))?.expiresAt).toEqual(expected)
    expect((await payloads().findOne({ _id: `${tag}-old:0` as never }))?.expiresAt).toEqual(
      expected,
    )
    expect((await events().findOne({ _id: `${tag}-set` as never }))?.expiresAt).toEqual(set)
    // A second pass finds nothing left to stamp among these.
    await stampTraceRetention(30)
    expect((await events().findOne({ _id: `${tag}-old` as never }))?.expiresAt).toEqual(expected)
  })
})
