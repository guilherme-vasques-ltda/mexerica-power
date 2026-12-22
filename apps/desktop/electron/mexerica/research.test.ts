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

const { researchChannels } = await import('./research.ts')
const call = researchChannels['mexerica:research']

test('each change goes to its own path, escaped', async () => {
  sent.length = 0
  answer = { status: 200, body: {} }
  await call(null, { kind: 'state' })
  await call(null, { kind: 'active', service: null })
  await call(null, { kind: 'saveKey', service: 'exa', key: 'fixture' })
  await call(null, { kind: 'testKey', service: 'exa' })
  await call(null, { kind: 'removeKey', service: '../bots/b' })
  await call(null, { kind: 'bot', botId: '../keys/exa', services: { exa: true } })
  assert.deepEqual(
    sent.map(({ url, init }) => [
      init.method,
      url.slice('https://api.example.test'.length),
      init.body,
    ]),
    [
      ['GET', '/mexerica-research', undefined],
      ['PUT', '/mexerica-research/active', '{"service":null}'],
      ['PUT', '/mexerica-research/keys/exa', '{"key":"fixture"}'],
      ['POST', '/mexerica-research/keys/exa/test', undefined],
      ['DELETE', '/mexerica-research/keys/..%2Fbots%2Fb', undefined],
      ['PUT', '/mexerica-research/bots/..%2Fkeys%2Fexa', '{"services":{"exa":true}}'],
    ],
  )
})

test('a server without research offers nothing; one that fails is not read as "no offer"', async () => {
  answer = { status: 404, body: {} }
  assert.equal(await call(null, { kind: 'offer' }), null)
  answer = { status: 500, body: {} }
  await assert.rejects(async () => call(null, { kind: 'offer' }))
})

test('a refusal reaches the window by its code, never with the key', async () => {
  const key = 'fixture-secret-key'

  answer = { status: 422, body: { error: { code: 'research_key_invalid', message: key } } }
  await assert.rejects(
    async () => call(null, { kind: 'saveKey', service: 'exa', key }),
    (err: Error) => err.message.includes('research_key_invalid') && !err.message.includes(key),
  )
})
