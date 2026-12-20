import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { MongoClient } from 'mongodb'

import { testReviewSealer } from '@/lib/test/gmail-review-test-sealer'

import { createGmailReviewService } from './gmail-review-service'
import { GMAIL_REVIEWS, createGmailReviewStore } from './gmail-review-store'

import type { SendOutcome } from './gmail-review-composio'
import type { LocalState, RemoteState } from './gmail-review-snapshot'
import type { GmailReview, OriginBinding } from './gmail-review-store'

const uri = process.env.TEST_MONGODB_URI
const dbName = `gmail_review_service_${String(process.pid)}`
const scope = { teamId: 'team-1', ownerId: 'owner', sessionId: 'session-1' }
const origin: OriginBinding = {
  sub: 'owner',
  own: 'owner',
  sid: 'session-1',
  tid: 'team-1',
  hum: true,
  jti: 'jti-1',
  iat: 1,
  exp: Math.floor(Date.now() / 1000) + 3600,
  ori: 'https://api.test',
}
const local: LocalState = {
  botId: 'bot-1',
  credentialId: 'cred-1',
  credentialFingerprint: 'fp',
  login: 'owner@example.test',
  composioAccountId: 'ca_1',
  composioUserId: 'team-1:owner',
  policyRevision: 1,
}
const remote: RemoteState = {
  accountStatus: 'ACTIVE',
  accountUserId: 'team-1:owner',
  accountToolkit: 'gmail',
  verifiedLogin: 'owner@example.test',
  tool: {
    slug: 'GMAIL_SEND_EMAIL',
    toolkit: 'gmail',
    version: 'v1',
    schemaHash: 's',
    plainTextFlag: true,
  },
}

let first: MongoClient
let second: MongoClient
let sends: string[]
let outcome: SendOutcome
let ids = 0

const serviceOn = (client: () => MongoClient) =>
  createGmailReviewService({
    store: createGmailReviewStore(
      () => client().db(dbName).collection<GmailReview>(GMAIL_REVIEWS),
      testReviewSealer,
    ),
    local: async () => structuredClone(local),
    // A remote read that yields, so racing requests interleave for real.
    remote: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1))

      return structuredClone(remote)
    },
    send: async (body) => {
      sends.push(body)

      return outcome
    },
    now: () => Date.now(),
    newId: () => {
      ids += 1

      return `${String(process.pid)}-${String(ids)}`
    },
  })
const a = serviceOn(() => first)
const b = serviceOn(() => second)
const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const collection = () => first.db(dbName).collection<GmailReview>(GMAIL_REVIEWS)

async function proposal(requestId: string) {
  const created = await a.propose({
    origin,
    selection: null,
    requestId,
    mail: { to: 'ana@example.test', subject: 'Original', body: 'Corpo original' },
  })
  const doc = await collection().findOne({ _id: created.approvalId })

  return { id: created.approvalId, revision: doc!.revision }
}

type Decision =
  { decision: 'allow' } | { decision: 'reject' } | { decision: 'edit_allow'; n: number }

const bodyOf = (d: Decision, revision: string) =>
  d.decision === 'edit_allow'
    ? {
        revision,
        decision: 'edit_allow',
        edit: { subject: `Edição ${String(d.n)}`, body: `Corpo ${String(d.n)}` },
      }
    : { revision, decision: d.decision }

describe.skipIf(!uri)('Gmail review decisions racing on MongoDB', () => {
  beforeAll(async () => {
    first = await new MongoClient(uri!).connect()
    second = await new MongoClient(uri!).connect()
  })
  afterAll(async () => {
    await first.db(dbName).dropDatabase()
    await first.close()
    await second.close()
  })
  beforeEach(async () => {
    sends = []
    outcome = 'sent'
    await collection().deleteMany({})
  })

  test('24 racing approvals, edits and rejections over two servers: one decision, at most one send of its bytes', async () => {
    for (let round = 0; round < 5; round += 1) {
      sends = []
      const { id, revision } = await proposal(`race-${String(round)}`)
      const decisions: Decision[] = Array.from({ length: 24 }, (_, i) =>
        i % 3 === 0
          ? { decision: 'reject' }
          : i % 3 === 1
            ? { decision: 'allow' }
            : { decision: 'edit_allow', n: i },
      )
      let release!: () => void
      const barrier = new Promise<void>((resolve) => {
        release = resolve
      })
      const racing = decisions.map(async (d, i) => {
        await barrier

        return (i % 2 ? a : b).decide(scope, id, json(bodyOf(d, revision)))
      })

      release()
      const results = await Promise.all(racing)
      const winners = results.flatMap((r, i) => (r.status === 200 ? [i] : []))

      expect(winners).toHaveLength(1)
      expect(results.filter((r) => r.status === 409)).toHaveLength(23)
      const winner = decisions[winners[0]!]!
      const stored = await collection().findOne({ _id: id })

      if (winner.decision === 'reject') {
        expect(sends).toHaveLength(0)
        expect(stored?.status).toBe('rejected')
      } else {
        expect(sends).toHaveLength(1)
        const sent = JSON.parse(sends[0]!).arguments as Record<string, string>

        expect(sent.recipient_email).toBe('ana@example.test')
        expect(sent.subject).toBe(
          winner.decision === 'allow' ? 'Original' : `Edição ${String(winner.n)}`,
        )
        expect(stored?.status).toBe('sent')
      }
      expect(stored?.content).toBeUndefined()
    }
  })

  test('each kind of winner, forced in turn, settles it and the rest send nothing', async () => {
    for (const [i, winner] of (
      [
        { decision: 'reject' },
        { decision: 'allow' },
        { decision: 'edit_allow', n: 7 },
      ] as Decision[]
    ).entries()) {
      sends = []
      const { id, revision } = await proposal(`forced-${String(i)}`)

      expect((await a.decide(scope, id, json(bodyOf(winner, revision)))).status).toBe(200)
      for (const other of [
        { decision: 'reject' },
        { decision: 'allow' },
        { decision: 'edit_allow', n: 8 },
      ] as Decision[]) {
        expect((await b.decide(scope, id, json(bodyOf(other, revision)))).status).toBe(409)
      }
      expect(sends).toHaveLength(winner.decision === 'reject' ? 0 : 1)
    }
  })

  test('a server that restarts, or a replayed request, never takes up an attempt in progress', async () => {
    const { id, revision } = await proposal('restart')

    // A server won the decision and stopped before sending.
    await collection().updateOne(
      { _id: id },
      {
        $set: { status: 'executing', attemptId: 'lost-worker', decidedAt: new Date() },
        $unset: { content: '' },
      },
    )
    const restarted = serviceOn(() => second)

    for (const d of [
      { decision: 'allow' },
      { decision: 'edit_allow', n: 1 },
      { decision: 'reject' },
    ] as Decision[]) {
      expect((await restarted.decide(scope, id, json(bodyOf(d, revision)))).status).toBe(409)
    }
    await createGmailReviewStore(collection, testReviewSealer).giveUpStuck(0)
    expect(await collection().findOne({ _id: id })).toMatchObject({
      status: 'unknown',
      reason: 'execution_deadline',
    })
    expect(
      (await restarted.decide(scope, id, json(bodyOf({ decision: 'allow' }, revision)))).status,
    ).toBe(409)
    expect(sends).toHaveLength(0)
  })

  test('an expired proposal the TTL has not removed yet cannot be approved', async () => {
    const { id, revision } = await proposal('expired')

    await collection().updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1) } })
    expect(await a.decide(scope, id, json(bodyOf({ decision: 'allow' }, revision)))).toEqual({
      status: 409,
      body: { code: 'expired' },
    })
    expect(await collection().findOne({ _id: id })).toMatchObject({ status: 'expired' })
    expect((await collection().findOne({ _id: id }))?.content).toBeUndefined()
    expect(sends).toHaveLength(0)
  })

  test('an unknown outcome is recorded once and never retried', async () => {
    const { id, revision } = await proposal('unknown')

    outcome = 'unknown'
    expect(await a.decide(scope, id, json(bodyOf({ decision: 'allow' }, revision)))).toMatchObject({
      status: 200,
      body: { status: 'unknown' },
    })
    expect((await b.decide(scope, id, json(bodyOf({ decision: 'allow' }, revision)))).status).toBe(
      409,
    )
    expect(sends).toHaveLength(1)
    expect(await collection().findOne({ _id: id })).toMatchObject({ status: 'unknown' })
  })
})
