import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MongoClient } from 'mongodb'

import { createPresentationProofs } from './presentation'

import type { PresentationRecord } from './presentation'
import type { Collection } from 'mongodb'

const URI = process.env.TEST_MONGODB_URI
let mongo: MongoClient
let replica: MongoClient
let first: Collection<PresentationRecord>
let second: Collection<PresentationRecord>
const db = `discovery_${randomUUID().replaceAll('-', '')}`

if (URI) {
  beforeAll(async () => {
    mongo = await MongoClient.connect(URI)
    replica = await MongoClient.connect(URI)
    first = mongo.db(db).collection<PresentationRecord>('presentations')
    second = replica.db(db).collection<PresentationRecord>('presentations')
  })
  afterAll(async () => {
    await mongo.db(db).dropDatabase()
    await Promise.all([mongo.close(), replica.close()])
  })
}

const audience = {
  teamId: 'fixture-team',
  sessionId: 'fixture-session',
  actorId: 'fixture-actor',
  turnId: 'fixture-turn',
  executionId: 'fixture-execution',
}

test.skipIf(!URI)('only one authenticated replica can consume the real card proof', async () => {
  const waitId = randomUUID()
  const serverContext = { chatV1Enabled: () => Promise.resolve(true) }
  const one = createPresentationProofs(first, serverContext)
  const two = createPresentationProofs(second, serverContext)
  const proof = await one.issue(audience, waitId, 'fixture-binding')
  const request = { ...proof, waitId, option: 'allow' }
  const actor = { audience, channel: 'chat-v1' } as const

  expect(proof?.nonce).toBeDefined()
  expect(proof?.nonce).not.toBe(waitId)
  expect(await first.findOne({ waitId })).not.toHaveProperty('nonce')
  expect(await two.consume(actor, { ...request, nonce: waitId }, 'fixture-binding')).toBeUndefined()
  expect(
    await two.consume(
      { ...actor, audience: { ...audience, actorId: 'another-actor' } },
      request,
      'fixture-binding',
    ),
  ).toBeUndefined()
  expect(await two.consume(actor, request, 'different-tool-or-arguments')).toBeUndefined()
  const outcomes = await Promise.all(
    Array.from({ length: 16 }, (_, i) =>
      (i % 2 ? one : two).consume(actor, request, 'fixture-binding'),
    ),
  )

  expect(outcomes.filter(Boolean)).toHaveLength(1)
  expect(outcomes.find(Boolean)).toBe('allow')
  expect(await two.consume(actor, request, 'fixture-binding')).toBeUndefined()
})

test.skipIf(!URI)(
  'a refusal consumes the presentation but never returns an allowance',
  async () => {
    const store = createPresentationProofs(first, { chatV1Enabled: () => Promise.resolve(true) })
    const waitId = randomUUID()
    const proof = await store.issue(audience, waitId, 'fixture-binding')
    const request = { ...proof, waitId, option: 'reject' }
    const actor = { audience, channel: 'chat-v1' } as const

    expect(await store.consume(actor, request, 'fixture-binding')).toBe('reject')
    expect(
      await store.consume(actor, { ...request, option: 'allow' }, 'fixture-binding'),
    ).toBeUndefined()
  },
)

test.skipIf(!URI)(
  'legacy, by-reference, voice and expired decisions cannot consume a proof',
  async () => {
    let now = 0
    let capable = true
    const store = createPresentationProofs(first, {
      now: () => now,
      chatV1Enabled: () => Promise.resolve(capable),
    })
    const waitId = randomUUID()
    const proof = await store.issue(audience, waitId, 'fixture-binding')
    const request = { ...proof, waitId, option: 'allow' }

    for (const channel of ['legacy-chat', 'voice', 'by-ref'] as const) {
      expect(await store.consume({ audience, channel }, request, 'fixture-binding')).toBeUndefined()
    }
    const chat = { audience, channel: 'chat-v1' } as const

    capable = false
    const withClaim = { ...request, capable: true }

    expect(await store.consume(chat, withClaim, 'fixture-binding')).toBeUndefined()
    expect(await store.issue(audience, waitId, 'fixture-binding')).toBeUndefined()
    capable = true
    expect(
      await store.consume(chat, { ...request, option: 'always' }, 'fixture-binding'),
    ).toBeUndefined()
    expect(
      await store.consume(chat, { ...request, option: undefined }, 'fixture-binding'),
    ).toBeUndefined()
    now = 120_000
    expect(await store.consume(chat, request, 'fixture-binding')).toBeUndefined()
  },
)
