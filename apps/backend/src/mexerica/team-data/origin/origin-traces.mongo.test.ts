// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set (MEP-1266).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { accountIdentity } from './account-domains'
import { DAY, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { eraseOriginData } from './run'
import { jobs } from './store'
import { tracesDomain } from './traces'

import type { ObjectId } from 'mongodb'

const NOW = new Date('2001-06-01T12:00:00Z')
const none = () => []

/** One small record and one large one, chunked, as the trace store writes them. */
async function seedTraces(fields: Record<string, string>, tag: string) {
  const big = `big-${tag}-${ids().hex}`

  await col('agent_trace_events').insertMany([
    { _id: `small-${tag}-${ids().hex}` as never, ...fields, ts: NOW, payload: '{}' },
    { _id: big as never, ...fields, ts: NOW, chunkCount: 2 },
  ])
  await col('agent_trace_payloads').insertMany(
    [0, 1].map((index) => ({
      _id: `${big}:${String(index)}` as never,
      eventId: big,
      sessionId: fields.sessionId,
      index,
      ts: NOW,
    })),
  )
}

async function request(user: ObjectId, requestedAt: Date) {
  await col('account_deletion_requests').insertOne({
    _id: user.toHexString() as never,
    email: 'x',
    requestedAt,
    dueAt: new Date(requestedAt.getTime() + 30 * DAY),
    status: 'requested',
    updatedAt: requestedAt,
  })
}

const chunksOf = (sessionId: string) => count('agent_trace_payloads', { sessionId })

describe.skipIf(!process.env.TEST_MONGODB_URI)('AI run records on erasure', () => {
  beforeAll(async () => {
    await connectDb()
    await reset()
  })
  afterAll(async () => {
    await closeDb()
  })

  test("a deleted team's records and their chunks go, in any id case; another team's stay", async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid, ago(31))
    const other = await seedTeam(owner.oid)
    const mine = `s-${ids().hex}`
    const theirs = `s-${ids().hex}`

    await seedTraces({ teamId: team.toHexString().toUpperCase(), sessionId: mine }, 'a')
    await seedTraces({ teamId: other.toHexString(), sessionId: theirs }, 'b')
    await eraseOriginData(NOW, [tracesDomain('team')], none)
    const job = await jobs().findOne({ identity: team.toHexString() })

    expect(job?.state).toBe('done')
    expect(job?.receipt?.counts['team-traces']?.agent_trace_events).toBe(2)
    expect(await count('agent_trace_events', { sessionId: mine })).toBe(0)
    expect(await chunksOf(mine)).toBe(0)
    expect(await count('agent_trace_events', { sessionId: theirs })).toBe(2)
    expect(await chunksOf(theirs)).toBe(2)
    expect(await count('teams', { _id: team })).toBe(0)
  })

  test("a person's records go with the account in any team; a teammate's in the same conversation stay", async () => {
    const user = await seedUser(`${ids().hex}@x.test`)
    const mate = await seedUser(`${ids().hex}@x.test`)
    const team = await seedTeam(mate, undefined, [user])
    const session = `s-${ids().hex}`

    await seedTraces(
      { teamId: team.toHexString(), userId: user.toHexString(), sessionId: session },
      'u',
    )
    await seedTraces(
      { teamId: team.toHexString(), userId: mate.toHexString(), sessionId: session },
      'm',
    )
    await request(user, ago(31))
    await eraseOriginData(NOW, [accountIdentity, tracesDomain('account')], none)

    expect((await jobs().findOne({ identity: user.toHexString() }))?.state).toBe('done')
    expect(await count('agent_trace_events', { userId: user.toHexString() })).toBe(0)
    expect(await count('agent_trace_events', { userId: mate.toHexString() })).toBe(2)
    expect(await chunksOf(session)).toBe(2)
    expect(await count('users', { _id: user })).toBe(0)
  })

  test('a record written after the purge holds the receipt, and the next pass takes it', async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid, ago(31))
    const session = `s-${ids().hex}`
    const domain = tracesDomain('team')
    let late = true
    const writing = {
      ...domain,
      erase: async () => {
        if (!late) return
        late = false
        await seedTraces({ teamId: team.toHexString(), sessionId: session }, 'late')
      },
    }

    await seedTraces({ teamId: team.toHexString(), sessionId: session }, 'early')
    await eraseOriginData(NOW, [writing], none)
    expect((await jobs().findOne({ identity: team.toHexString() }))?.state).toBe('done')
    expect(await count('agent_trace_events', { sessionId: session })).toBe(0)
    expect(await chunksOf(session)).toBe(0)
  })
})
