import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const sent: { url: string; init: RequestInit }[] = []
let answer: { status: number; body: unknown } = { status: 200, body: {} }

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      api: 'https://api.example.test',
      token: 'session',
      userId: 'person-a',
      epoch: 1,
      signal: new AbortController().signal,
    }),
    accountSignal: (current: { signal: AbortSignal }) => current.signal,
    stillCurrent: () => {},
  },
})
globalThis.fetch = (async (url: string, init: RequestInit) => {
  sent.push({ url, init })

  return new Response(JSON.stringify(answer.body), {
    status: answer.status,
    headers: { 'content-type': 'application/json' },
  })
}) as typeof fetch

const { imageChannels } = await import('./images.ts')
const call = imageChannels['mexerica:images']

test('each request goes to its own path, escaped, and a yes carries the terms shown', async () => {
  await call(null, { kind: 'state' })
  await call(null, { kind: 'saveKey', key: 'fixture' })
  await call(null, { kind: 'testKey' })
  await call(null, { kind: 'removeKey' })
  await call(null, { kind: 'bot', botId: '../key', allowed: true })
  await call(null, { kind: 'order', orderId: 'o1' })
  await call(null, { kind: 'confirm', orderId: '../../x', digest: 'terms' })
  await call(null, { kind: 'cancel', orderId: 'o1' })
  assert.deepEqual(
    sent.map(({ url, init }) => [
      init.method ?? 'GET',
      url.slice('https://api.example.test/mexerica-images'.length),
      init.body,
    ]),
    [
      ['GET', '', undefined],
      ['PUT', '/key', '{"key":"fixture"}'],
      ['POST', '/key/test', undefined],
      ['DELETE', '/key', undefined],
      ['PUT', '/bots/..%2Fkey', '{"allowed":true}'],
      ['GET', '/orders/o1', undefined],
      ['POST', '/orders/..%2F..%2Fx/confirm', '{"digest":"terms"}'],
      ['POST', '/orders/o1/cancel', undefined],
    ],
  )
})

test('letting a Bot use the key goes to its own path, escaped', async () => {
  sent.length = 0
  await call(null, { kind: 'grants' })
  await call(null, { kind: 'grant', teamId: 't1', sessionId: '../x' })
  await call(null, { kind: 'setGrant', teamId: 't1', sessionId: 'b1', allowed: true })
  assert.deepEqual(
    sent.map(({ url, init }) => [
      init.method ?? 'GET',
      url.slice('https://api.example.test/mexerica-fal'.length),
      init.body,
    ]),
    [
      ['GET', '/grants', undefined],
      ['GET', '/grants/t1/..%2Fx', undefined],
      ['PUT', '/grants/t1/b1', '{"allowed":true}'],
    ],
  )
  answer = { status: 404, body: {} }
  assert.equal(await call(null, { kind: 'grant', teamId: 't1', sessionId: 'b1' }), null)
  assert.equal(await call(null, { kind: 'grants' }), null)
})

test('a server without images, or without the request, has none; one that fails is an error', async () => {
  for (const op of [{ kind: 'offer' }, { kind: 'order', orderId: 'o1' }] as const) {
    answer = { status: 404, body: {} }
    assert.equal(await call(null, op), null)
    answer = { status: 500, body: {} }
    await assert.rejects(async () => call(null, op))
  }
})

test('a refusal reaches the window by its code, never with the key', async () => {
  const key = 'fixture-secret-key'

  answer = { status: 422, body: { error: { code: 'image_key_invalid', message: key } } }
  await assert.rejects(
    async () => call(null, { kind: 'saveKey', key }),
    (err: Error) => err.message.includes('image_key_invalid') && !err.message.includes(key),
  )
})
