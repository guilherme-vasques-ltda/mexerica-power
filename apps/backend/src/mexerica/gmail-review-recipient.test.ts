import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'

import { eraseAccountDestinations, rememberRead } from './destinations/store'
import { mongoHumanTurnStore } from './device-apps/human-turn'
import { recipientSource } from './gmail-review-recipient'

const userId = new ObjectId().toHexString()
const sessionId = crypto.randomUUID()
const messageId = 'm1'
const origin = { own: userId, sub: userId, hum: true, sid: sessionId, jti: 'turn-id' }
const metadata = { source: 'nuphos', sender: { id: userId, type: 'user' } }
const to = 'ana@example.test'
const fixture = (text: string) => ({
  turn: async () => ({ messageId, jti: origin.jti }),
  message: async () => ({ metadata, parts: [{ type: 'text', text }] }),
  outside: async () => [],
})

test('only the address in the request that started this turn counts', async () => {
  const request = fixture('Escreva a ANA@example.test.')

  expect(await recipientSource(origin, to, request)).toEqual({ message: true })
  const attached = fixture(
    '<untrusted_browser_page>ana@example.test</untrusted_browser_page> Send to bia@example.test',
  )

  expect(await recipientSource(origin, to, attached)).toEqual({ message: false })
  expect(await recipientSource(origin, 'bia@example.test', attached)).toEqual({ message: true })
  for (const changed of [{ hum: false }, { sub: 'other' }, { jti: 'old' }]) {
    expect(await recipientSource({ ...origin, ...changed }, to, request)).toEqual({
      message: false,
    })
  }
  for (const text of [
    'joana@example.test',
    'jo!ana@example.test',
    'ana@example.test.com',
    '<untrusted_browser_page>ana@example.test',
  ]) {
    expect(await recipientSource(origin, to, fixture(text))).toEqual({ message: false })
  }
  expect(
    await recipientSource(origin, to, {
      ...request,
      message: async () => ({
        metadata: { ...metadata, unattested: true },
        parts: [{ type: 'text', text: to }],
      }),
    }),
  ).toEqual({ message: false })
})

test('outside evidence never credits the user, even when names match', async () => {
  for (const from of ['file', 'page', 'mail', 'service'] as const) {
    expect(
      await recipientSource(origin, to, {
        ...fixture('Enviar a Ana'),
        outside: async () => [{ from, names: ['Ana'], address: to }],
      }),
    ).toEqual({ message: false, outside: from })
  }
})

test('expired or unavailable evidence is unknown', async () => {
  const request = fixture('Ana')

  expect(
    await recipientSource(origin, to, {
      ...request,
      outside: async () => [{ from: 'file', expiresAt: new Date(0) }],
    }),
  ).toEqual({ message: false })
  expect(
    await recipientSource(origin, to, {
      ...request,
      turn: async () => {
        throw new Error('unavailable')
      },
    }),
  ).toEqual({ message: false })
})

test('a failed or late lookup does not discard the other observation', async () => {
  const request = fixture(`Send to ${to}`)
  const unavailable = () => {
    throw new Error('unavailable')
  }

  expect(await recipientSource(origin, to, { ...request, outside: unavailable })).toEqual({
    message: true,
  })
  expect(
    await recipientSource(origin, to, {
      ...request,
      turn: async () => unavailable(),
      outside: async () => [{ from: 'file' }],
    }),
  ).toEqual({ message: false, outside: 'file' })
  expect(
    await recipientSource(origin, to, { ...request, outside: () => new Promise(() => {}) }),
  ).toEqual({ message: true })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('Gmail recipient observations in MongoDB', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await eraseAccountDestinations(userId)
    await agentMessages().deleteMany({ userId })
    await db().collection('mexerica_device_app_human_turns').deleteMany({ userId })
    await closeDb()
  })

  test('the request and a previous read are independent, scoped to the owner', async () => {
    const mark = { sessionId, userId, messageId, nonce: 'nonce' }
    const turns = mongoHumanTurnStore()

    await turns.record(sessionId, userId, messageId, mark.nonce)
    await turns.bind(mark, 'turn', origin.jti)
    await agentMessages().insertOne({
      sessionId,
      userId,
      messageId,
      index: 0,
      role: 'user',
      metadata,
      parts: [{ type: 'text', text: 'Escreva a ' + to }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await rememberRead(userId, [{ address: to, names: [], field: false }], 'mail', false)
    expect(await recipientSource(origin, to)).toEqual({ message: true, outside: 'mail' })
    const other = new ObjectId().toHexString()

    expect(await recipientSource({ ...origin, sub: other, own: other }, to)).toEqual({
      message: false,
    })
    await agentMessages().deleteMany({ userId })
    expect(await recipientSource(origin, to)).toEqual({ message: false, outside: 'mail' })
  })
})
