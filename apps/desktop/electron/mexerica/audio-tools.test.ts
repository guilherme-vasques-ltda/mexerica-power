import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

// Audio tools reach only their own paths, escaped, read with GET and saved with PUT.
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

const { audioToolsChannels } = await import('./audio-tools.ts')
const call = audioToolsChannels['mexerica:audioTools']

test("a person's choice is read and saved on the service's path", async () => {
  sent.length = 0
  answer = { status: 200, body: { choice: { enabled: true } } }
  assert.deepEqual(await call(null, 'team 1', { service: 'elevenlabs' }), {
    choice: { enabled: true },
  })
  await call(null, 'team 1', { service: 'elevenlabs' }, { enabled: false })
  assert.deepEqual(
    sent.map(({ url, init }) => [init.method, url, init.body]),
    [
      [
        'GET',
        'https://api.example.test/mexerica-voice/audio-tools/elevenlabs?teamId=team%201',
        undefined,
      ],
      [
        'PUT',
        'https://api.example.test/mexerica-voice/audio-tools/elevenlabs?teamId=team%201',
        '{"enabled":false}',
      ],
    ],
  )
})

test("a Bot's switch goes on its own escaped path", async () => {
  sent.length = 0
  await call(null, 't', { botId: '../keys' }, { services: { elevenlabs: true } })
  assert.equal(
    sent[0]?.url,
    'https://api.example.test/mexerica-voice/audio-tools/bots/..%2Fkeys?teamId=t',
  )
})

test('a refusal reaches the window by its known code only', async () => {
  answer = {
    status: 409,
    body: { error: { code: 'voice_audio_tools_off', message: 'secret-looking echo' } },
  }
  await assert.rejects(
    call(null, 't', { botId: 'b' }, { services: { elevenlabs: true } }),
    (err) => {
      assert.doesNotMatch(String((err as Error).message), /secret-looking/u)
      assert.match(String((err as Error).message), /Turn the service on/u)

      return true
    },
  )
})
