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

const { outsideCheckChannels } = await import('./outside-check.ts')
const call = outsideCheckChannels['mexerica:outsideCheck']

test('each change goes to its own path, escaped', async () => {
  sent.length = 0
  answer = { status: 200, body: {} }
  await call(null, { kind: 'state' })
  await call(null, { kind: 'enabled', enabled: true })
  await call(null, { kind: 'saveKey', provider: 'google', key: 'fixture' })
  await call(null, { kind: 'testKey', provider: 'google' })
  await call(null, { kind: 'removeKey', provider: '../x' })
  assert.deepEqual(
    sent.map(({ url, init }) => [
      init.method,
      url.slice('https://api.example.test'.length),
      init.body,
    ]),
    [
      ['GET', '/mexerica-outside-check', undefined],
      ['PUT', '/mexerica-outside-check', '{"enabled":true}'],
      ['PUT', '/mexerica-outside-check/keys/google', '{"key":"fixture"}'],
      ['POST', '/mexerica-outside-check/keys/google/test', undefined],
      ['DELETE', '/mexerica-outside-check/keys/..%2Fx', undefined],
    ],
  )
})

test('an older server offers nothing; one that fails is not read as "no offer"', async () => {
  answer = { status: 404, body: {} }
  assert.equal(await call(null, { kind: 'offer' }), null)
  answer = { status: 500, body: {} }
  await assert.rejects(async () => call(null, { kind: 'offer' }))
})

test('a refusal reaches the window by its code, never with the key', async () => {
  const key = 'fixture-secret-key'

  answer = { status: 409, body: { error: { code: 'outside_check_needs_key', message: key } } }
  await assert.rejects(
    async () => call(null, { kind: 'enabled', enabled: true }),
    (err: Error) => err.message.includes('outside_check_needs_key') && !err.message.includes(key),
  )
})
