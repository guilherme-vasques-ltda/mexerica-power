import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

// Voice cost reaches only its own paths: the month and a Bot's read with GET, the cap saved with PUT.
const sent: { url: string; init: RequestInit }[] = []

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

  return new Response(JSON.stringify({ month: '2026-12' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}) as typeof fetch

const { voiceCostChannels } = await import('./voice-cost.ts')
const call = voiceCostChannels['mexerica:voiceCost']

test('the month, the cap and a Bot each go to their own path', async () => {
  sent.length = 0
  assert.deepEqual(await call(null), { month: '2026-12' })
  await call(null, { cap: 12.5 })
  await call(null, { cap: null })
  await call(null, { botId: 'bot/1' })
  assert.deepEqual(
    sent.map(({ url, init }) => [init.method, url, init.body ?? null]),
    [
      ['GET', 'https://api.example.test/mexerica-voice/cost', null],
      ['PUT', 'https://api.example.test/mexerica-voice/cost/cap', '{"usd":12.5}'],
      ['PUT', 'https://api.example.test/mexerica-voice/cost/cap', '{"usd":null}'],
      ['GET', 'https://api.example.test/mexerica-voice/cost/bots/bot%2F1', null],
    ],
  )
})
