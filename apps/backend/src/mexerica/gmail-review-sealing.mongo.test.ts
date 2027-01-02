// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { MongoClient } from 'mongodb'

import { testReviewSealer as sealer } from '@/lib/test/gmail-review-test-sealer'

import { GMAIL_SEND_KIND } from './approval-edit'
import { GMAIL_REVIEWS, createGmailReviewStore } from './gmail-review-store'

import type { GmailReview, ReviewScope } from './gmail-review-store'

// What MongoDB holds of a pending review (MEP-805): the address, subject and text
// only sealed, read back byte for byte, and gone once the review leaves pending.
const uri = process.env.TEST_MONGODB_URI
const mongoEnabled = Boolean(uri)
const dbName = `gmail_review_seal_${String(process.pid)}`

let client: MongoClient
const collection = () => client.db(dbName).collection<GmailReview>(GMAIL_REVIEWS)
const store = createGmailReviewStore(collection, sealer)
const scope: ReviewScope = { teamId: 't1', ownerId: 'u1', sessionId: 's1' }
// Distinct enough that no other field could hold them by chance.
const content = {
  to: 'destinataria.unica@exemplo.test',
  subject: 'Assunto-secreto-7f3a',
  body: 'Corpo-secreto-9c1e\ncom duas linhas',
}
const provenanceStamp =
  '---\nRequested by Solicitante-Secreto-4b2d (secreto@exemplo.test) via Mexerica bot "bot:s1"'
const words = [content.to, content.subject, 'Corpo-secreto-9c1e', 'Solicitante-Secreto-4b2d']

function review(id: string, overrides: Partial<GmailReview> = {}): GmailReview {
  const now = Date.now()

  return {
    _id: id,
    kind: GMAIL_SEND_KIND,
    ...scope,
    requestId: `request-${id}`,
    requestHash: 'hash',
    status: 'pending',
    revision: `rev-${id}`,
    proposalDigest: 'proposal',
    snapshotHash: 'snapshot',
    snapshot: {} as GmailReview['snapshot'],
    selection: null,
    origin: {
      sub: 'u1',
      own: 'u1',
      sid: 's1',
      tid: 't1',
      hum: true,
      jti: 'jti',
      iat: 1,
      exp: 2,
      ori: 'https://api.test',
    },
    from: 'owner@example.test',
    content,
    recipientSource: { message: false, outside: 'file' },
    provenanceStamp,
    createdAt: new Date(now),
    expiresAt: new Date(now + 10 * 60_000),
    purgeAt: new Date(now + 24 * 3_600_000),
    ...overrides,
  }
}

/** The document's raw BSON bytes, as stored. */
async function rawBytes(id: string): Promise<string> {
  const raw = await client
    .db(dbName)
    .collection(GMAIL_REVIEWS)
    .findOne({ _id: id as never }, { raw: true })

  if (!raw) throw new Error(`no document ${id}`)

  return Buffer.from(raw as unknown as Uint8Array).toString('utf8')
}

describe.skipIf(!mongoEnabled)('Gmail review content at rest', () => {
  beforeAll(async () => {
    client = await new MongoClient(uri!).connect()
    await client.db(dbName).dropDatabase()
  })
  afterAll(async () => {
    await client.db(dbName).dropDatabase()
    await client.close()
  })

  test('a pending review holds no address, subject or text in clear', async () => {
    await store.create(review('seal-1'))
    const bytes = await rawBytes('seal-1')

    for (const word of words) expect(bytes).not.toContain(word)
    expect(bytes).not.toContain('content')
    expect(bytes).not.toContain('recipientSource')
    expect((await store.get(scope, 'seal-1'))?.recipientSource).toEqual({
      message: false,
      outside: 'file',
    })
    expect(bytes).not.toContain('provenanceStamp')
    expect(bytes).toContain('sealed')
  })

  test('every read opens it back byte for byte', async () => {
    expect((await store.get(scope, 'seal-1'))?.content).toEqual(content)
    expect((await store.get(scope, 'seal-1'))?.provenanceStamp).toBe(provenanceStamp)
    expect((await store.findRequest(scope, 'request-seal-1'))?.content).toEqual(content)
    expect((await store.listPending(scope, { limit: 5 })).items[0]?.content).toEqual(content)
    const replay = await store.create(review('seal-other-id', { requestId: 'request-seal-1' }))

    expect(replay).toMatchObject({ replayed: true, review: { _id: 'seal-1', content } })
  })

  test('an envelope moved to another review does not open there', async () => {
    await store.create(review('seal-2'))
    const first = await collection().findOne({ _id: 'seal-1' })

    await collection().updateOne(
      { _id: 'seal-2' },
      { $set: { sealed: (first as unknown as { sealed: unknown }).sealed } as never },
    )
    expect((await store.get(scope, 'seal-2'))?.content).toBeUndefined()
  })

  test('deciding, expiring or rejecting removes the sealed text', async () => {
    await store.create(review('seal-3'))
    await store.create(review('seal-4'))
    await store.create(review('seal-5', { expiresAt: new Date(Date.now() - 1_000) }))
    const claim = (id: string, to: 'executing' | 'rejected') =>
      store.claim({
        scope,
        id,
        revision: `rev-${id}`,
        proposalDigest: 'proposal',
        to,
        attemptId: `attempt-${id}`,
      })

    expect((await claim('seal-3', 'executing'))?.content).toEqual(content)
    await claim('seal-4', 'rejected')
    await store.expirePending()
    for (const id of ['seal-3', 'seal-4', 'seal-5']) {
      const bytes = await rawBytes(id)

      expect(bytes).not.toContain('sealed')
      for (const word of words) expect(bytes).not.toContain(word)
      expect((await store.get(scope, id))?.content).toBeUndefined()
    }
  })
})
