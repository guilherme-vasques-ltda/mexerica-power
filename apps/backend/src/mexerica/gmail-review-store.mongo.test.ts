import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { MongoClient } from 'mongodb'

import { testReviewSealer } from '@/lib/test/gmail-review-test-sealer'

import { GMAIL_SEND_KIND } from './approval-edit'
import { GMAIL_REVIEWS, createGmailReviewStore } from './gmail-review-store'

import type { GmailReview, ReviewScope } from './gmail-review-store'

const uri = process.env.TEST_MONGODB_URI
const mongoEnabled = Boolean(uri)
const dbName = `gmail_review_${String(process.pid)}`

// Two clients: two server instances racing over one database.
let first: MongoClient
let second: MongoClient
const storeOf = (client: () => MongoClient) =>
  createGmailReviewStore(
    () => client().db(dbName).collection<GmailReview>(GMAIL_REVIEWS),
    testReviewSealer,
  )
const a = storeOf(() => first)
const b = storeOf(() => second)

const scope: ReviewScope = { teamId: 't1', ownerId: 'u1', sessionId: 's1' }
let seq = 0

function review(overrides: Partial<GmailReview> = {}): GmailReview {
  seq += 1
  const now = Date.now()

  return {
    _id: `review-${String(seq)}`,
    kind: GMAIL_SEND_KIND,
    ...scope,
    requestId: `request-${String(seq)}`,
    requestHash: 'hash-1',
    status: 'pending',
    revision: `rev-${String(seq)}`,
    proposalDigest: 'proposal-1',
    snapshotHash: 'snapshot-1',
    snapshot: {} as GmailReview['snapshot'],
    selection: null,
    origin: {
      sub: 'u1',
      own: 'u1',
      sid: 's1',
      tid: 't1',
      hum: true,
      jti: 'jti-1',
      iat: 1,
      exp: 2,
      ori: 'https://api.test',
    },
    from: 'owner@example.test',
    content: { to: 'ana@example.test', subject: 'Oi', body: 'Corpo' },
    createdAt: new Date(now),
    expiresAt: new Date(now + 10 * 60_000),
    purgeAt: new Date(now + 24 * 3_600_000),
    ...overrides,
  }
}

const claimOf = (doc: GmailReview, attempt: string, to: 'executing' | 'rejected') => ({
  scope,
  id: doc._id,
  revision: doc.revision,
  proposalDigest: doc.proposalDigest,
  to,
  attemptId: attempt,
  ...(to === 'executing' ? { finalDigest: `final-${attempt}` } : {}),
})

describe.skipIf(!mongoEnabled)('Gmail review store with MongoDB', () => {
  beforeAll(async () => {
    first = await new MongoClient(uri!).connect()
    second = await new MongoClient(uri!).connect()
    await a.ensureIndexes()
  })
  afterAll(async () => {
    await first.db(dbName).dropDatabase()
    await first.close()
    await second.close()
  })
  beforeEach(async () => {
    await first.db(dbName).collection(GMAIL_REVIEWS).deleteMany({})
  })

  test('creates once per request id; a replay with the same request returns the first', async () => {
    const doc = review()
    const created = await a.create(doc)
    const replay = await b.create({ ...doc, _id: 'another-id' })

    expect(created).toMatchObject({ replayed: false, review: { _id: doc._id } })
    expect(replay).toMatchObject({ replayed: true, review: { _id: doc._id } })
    await expect(
      b.create({ ...doc, _id: 'third-id', requestHash: 'different' }),
    ).rejects.toMatchObject({ status: 409, code: 'request_id_reused' })
    expect(await first.db(dbName).collection(GMAIL_REVIEWS).countDocuments()).toBe(1)
  })

  test('the indexes include a unique request key and a TTL on purgeAt', async () => {
    const indexes = await first.db(dbName).collection(GMAIL_REVIEWS).indexes()
    const ttl = indexes.find((index) => index.key.purgeAt === 1)
    const unique = indexes.find((index) => index.unique)

    expect(ttl?.expireAfterSeconds).toBe(0)
    expect(unique?.key).toEqual({ teamId: 1, ownerId: 1, sessionId: 1, requestId: 1 })
  })

  test('20+ racing decisions from two instances: exactly one leaves pending, nothing reopens', async () => {
    for (let round = 0; round < 3; round += 1) {
      const doc = review()

      await a.create(doc)
      const kinds = Array.from({ length: 24 }, (_, i) =>
        i % 3 === 0 ? 'rejected' : 'executing',
      ) as ('executing' | 'rejected')[]
      let release!: () => void
      const barrier = new Promise<void>((resolve) => {
        release = resolve
      })
      const racers = kinds.map(async (to, i) => {
        await barrier

        return (i % 2 ? a : b).claim(claimOf(doc, `attempt-${String(i)}`, to))
      })

      release()
      const results = await Promise.all(racers)
      const winners = results.flatMap((prior, i) => (prior ? [i] : []))

      expect(winners).toHaveLength(1)
      const winner = winners[0]!
      const stored = await a.get(scope, doc._id)

      expect(results[winner]?.status).toBe('pending')
      expect(stored?.status).toBe(kinds[winner]!)
      expect(stored?.attemptId).toBe(`attempt-${String(winner)}`)
      expect(stored?.content).toBeUndefined()
      expect(stored?.decidedAt).toBeInstanceOf(Date)
      // Every later claim finds nothing to take.
      expect(await b.claim(claimOf(doc, 'late', 'executing'))).toBeNull()
    }
  })

  test('each kind of decision can win, and the other then finds nothing', async () => {
    for (const to of ['executing', 'rejected'] as const) {
      const doc = review()

      await a.create(doc)
      expect(await a.claim(claimOf(doc, 'first', to))).not.toBeNull()
      expect(await b.claim(claimOf(doc, 'second', 'executing'))).toBeNull()
      expect(await b.claim(claimOf(doc, 'third', 'rejected'))).toBeNull()
      expect((await a.get(scope, doc._id))?.status).toBe(to)
    }
  })

  test('a claim needs the same scope, revision and proposal, and a deadline still ahead by the database clock', async () => {
    const doc = review()
    const expired = review({ expiresAt: new Date(Date.now() - 1_000) })

    await a.create(doc)
    await a.create(expired)
    expect(await a.claim({ ...claimOf(doc, 'x', 'executing'), revision: 'other' })).toBeNull()
    expect(await a.claim({ ...claimOf(doc, 'x', 'executing'), proposalDigest: 'other' })).toBeNull()
    expect(
      await a.claim({ ...claimOf(doc, 'x', 'executing'), scope: { ...scope, ownerId: 'u2' } }),
    ).toBeNull()
    expect(
      await a.claim({ ...claimOf(doc, 'x', 'executing'), scope: { ...scope, sessionId: 's2' } }),
    ).toBeNull()
    expect(await a.claim(claimOf(expired, 'x', 'executing'))).toBeNull()
    expect((await a.get(scope, doc._id))?.status).toBe('pending')
  })

  test('only the attempt that won can record the outcome, once', async () => {
    const doc = review()

    await a.create(doc)
    await a.claim(claimOf(doc, 'winner', 'executing'))
    expect(await b.finish({ id: doc._id, attemptId: 'intruder', status: 'sent' })).toBe(false)
    expect(await a.finish({ id: doc._id, attemptId: 'winner', status: 'sent' })).toBe(true)
    expect(
      await b.finish({ id: doc._id, attemptId: 'winner', status: 'unknown', reason: 'late' }),
    ).toBe(false)
    expect(await a.get(scope, doc._id)).toMatchObject({ status: 'sent' })
  })

  test('the sweeps expire pending proposals and give up on stuck attempts, never reopening', async () => {
    const old = review({ expiresAt: new Date(Date.now() - 1_000) })
    const live = review()
    const stuck = review()

    for (const doc of [old, live, stuck]) await a.create(doc)
    await a.claim(claimOf(stuck, 'slow', 'executing'))
    await first
      .db(dbName)
      .collection<GmailReview>(GMAIL_REVIEWS)
      .updateOne({ _id: stuck._id }, { $set: { decidedAt: new Date(Date.now() - 120_000) } })

    expect(await b.expirePending()).toBe(1)
    expect(await b.giveUpStuck(60_000)).toBe(1)
    expect(await a.get(scope, old._id)).toMatchObject({ status: 'expired', reason: 'expired' })
    expect((await a.get(scope, old._id))?.content).toBeUndefined()
    expect(await a.get(scope, stuck._id)).toMatchObject({
      status: 'unknown',
      reason: 'execution_deadline',
    })
    expect((await a.get(scope, live._id))?.status).toBe('pending')
    // An attempt the sweep gave up on cannot record a late outcome, and a replayed claim takes nothing.
    expect(await a.finish({ id: stuck._id, attemptId: 'slow', status: 'sent' })).toBe(false)
    expect(await a.claim(claimOf(stuck, 'again', 'executing'))).toBeNull()
  })

  test('lists pending proposals of one scope in creation order, by cursor, and receipts apart', async () => {
    const base = Date.now()
    const docs = [0, 1, 2].map((i) => review({ createdAt: new Date(base + i) }))

    for (const doc of docs) await a.create(doc)
    await a.create(review({ sessionId: 's2' }))
    await a.create(review({ ownerId: 'u2' }))
    await a.create(review({ teamId: 't2' }))
    const decided = review({ createdAt: new Date(base + 3) })

    await a.create(decided)
    await a.claim(claimOf(decided, 'r', 'rejected'))

    const page1 = await b.listPending(scope, { limit: 2 })
    const page2 = await b.listPending(scope, { limit: 2, cursor: page1.nextCursor! })

    expect(page1.items.map((item) => item._id)).toEqual([docs[0]!._id, docs[1]!._id])
    expect(page2.items.map((item) => item._id)).toEqual([docs[2]!._id])
    expect(page2.nextCursor).toBeNull()
    expect(await b.listPending(scope, { limit: 2, cursor: 'garbage' })).toEqual({
      items: [],
      nextCursor: null,
    })
    const receipts = await b.listReceipts(scope, 10)

    expect(receipts.map((item) => item._id)).toEqual([decided._id])
    expect(receipts[0]?.content).toBeUndefined()
  })

  test('receipts come newest outcome first, whatever order the proposals were made in', async () => {
    const base = Date.now()
    const older = review({ createdAt: new Date(base - 60_000) })
    const newer = review({ createdAt: new Date(base - 30_000) })
    const pause = () => new Promise((resolve) => setTimeout(resolve, 15))

    await a.create(older)
    await a.create(newer)
    // The newer proposal is decided first, sent; the older one last, unknown.
    await a.claim(claimOf(newer, 'n', 'executing'))
    await a.finish({ id: newer._id, attemptId: 'n', status: 'sent' })
    await pause()
    await b.claim(claimOf(older, 'o', 'executing'))
    await b.finish({ id: older._id, attemptId: 'o', status: 'unknown' })

    const receipts = await b.listReceipts(scope, 10)

    expect(receipts.map((item) => [item._id, item.status])).toEqual([
      [older._id, 'unknown'],
      [newer._id, 'sent'],
    ])
  })

  test('team and account erasure remove the rows', async () => {
    await a.create(review())
    await a.create(review({ teamId: 't2', ownerId: 'u2' }))
    await a.eraseTeam('t1')
    expect(await first.db(dbName).collection(GMAIL_REVIEWS).countDocuments()).toBe(1)
    await a.eraseAccount('u2')
    expect(await first.db(dbName).collection(GMAIL_REVIEWS).countDocuments()).toBe(0)
  })
})
