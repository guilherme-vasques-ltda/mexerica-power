import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const SECRET = 'ek_fixture_short_credential'
const requests: { method: string; path: string; body?: unknown }[] = []
let sessionReply: unknown = {
  session: {
    provider: 'openai',
    model: 'gpt-realtime',
    voice: 'marin',
    secret: SECRET,
    expiresAt: '2026-12-05T12:02:00.000Z',
    transport: 'webrtc',
    limits: { maxCallSeconds: 600, silenceSeconds: 30 },
  },
}

mock.module('./voice.ts', {
  namedExports: {
    INSECURE_SERVER: 'insecure',
    voiceChannels: {},
    voiceErrorFor: () => new Error('refused'),
    voiceRequest: async (method: string, path: string, body?: unknown) => {
      requests.push({ method, path, body })
      if (typeof sessionReply === 'function')
        return (sessionReply as (body: unknown) => unknown)(body)

      return sessionReply
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ token: 't', api: 'https://api.test' }),
    accountSignal: () => new AbortController().signal,
    stillCurrent: () => undefined,
  },
})

const { connectLiveCall, previewLiveVoice } = await import('./voice-realtime.ts')
const OFFER = 'v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n'
const ANSWER = 'v=0\r\no=- 2 2 IN IP4 0.0.0.0\r\n'

function provider(reply: () => Response) {
  const seen: { url: string; init?: RequestInit }[] = []

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(input), init })

    return reply()
  }

  return seen
}

test('the window gets the provider answer and the limits, never the short credential', async () => {
  const seen = provider(() => new Response(ANSWER, { status: 201 }))
  const connection = await connectLiveCall(
    'openai',
    { model: 'gpt-realtime', voice: 'marin', language: 'pt-BR' },
    OFFER,
  )

  assert.deepEqual(connection, {
    answerSdp: ANSWER,
    model: 'gpt-realtime',
    voice: 'marin',
    limits: { maxCallSeconds: 600, silenceSeconds: 30 },
  })
  assert.equal(JSON.stringify(connection).includes(SECRET), false)
  assert.deepEqual(requests.at(-1), {
    method: 'POST',
    path: '/mexerica-voice/realtime/openai/session',
    body: { model: 'gpt-realtime', voice: 'marin', language: 'pt-BR' },
  })
  assert.equal(seen[0]?.url, 'https://api.openai.com/v1/realtime/calls')
  assert.equal((seen[0]?.init?.headers as Record<string, string>).authorization, `Bearer ${SECRET}`)
  assert.equal(seen[0]?.init?.redirect, 'error')
  assert.equal(seen[0]?.init?.body, OFFER)
})

test('a refusal from the provider passes on only a category, never its text', async () => {
  provider(() => new Response(`bad credential ${SECRET}`, { status: 401 }))
  await assert.rejects(
    connectLiveCall('openai', { language: 'en' }, OFFER),
    (error: Error) =>
      !error.message.includes(SECRET) && error.message.includes('voice_provider_unreachable'),
  )
  provider(() => new Response('slow down', { status: 429 }))
  await assert.rejects(
    connectLiveCall('openai', { language: 'en' }, OFFER),
    /voice_provider_limited/u,
  )
  provider(() => new Response('<html>not sdp</html>', { status: 200 }))
  await assert.rejects(
    connectLiveCall('openai', { language: 'en' }, OFFER),
    /voice_provider_unreachable/u,
  )
})

test('an unknown provider, a bad offer or a broken server answer never reach the provider', async () => {
  const seen = provider(() => new Response(ANSWER))
  const before = requests.length

  await assert.rejects(connectLiveCall('google', { language: 'en' }, OFFER))
  await assert.rejects(connectLiveCall('openai', { language: 'en' }, 'not an offer'))
  assert.equal(requests.length, before)
  sessionReply = { session: { secret: SECRET, model: 'm', voice: 'v', transport: 'websocket' } }
  await assert.rejects(connectLiveCall('openai', { language: 'en' }, OFFER))
  assert.equal(seen.length, 0)
})

test('a voice preview asks for the picked model and voice and plays what comes back', async () => {
  const seen = provider(
    () =>
      new Response(new Uint8Array([82, 73, 70, 70]), { headers: { 'content-type': 'audio/wav' } }),
  )
  const { type, audio } = await previewLiveVoice('openai', 'cedar', 'pt-BR', 'gpt-realtime-mini')

  assert.equal(type, 'audio/wav')
  assert.deepEqual([...audio], [82, 73, 70, 70])
  assert.equal(seen[0]?.url, 'https://api.test/mexerica-voice/realtime/openai/preview')
  assert.deepEqual(JSON.parse(String(seen[0]?.init?.body)), {
    model: 'gpt-realtime-mini',
    voice: 'cedar',
    language: 'pt-BR',
  })
})

test('a saved model the account no longer has is tried once more with the server defaults', async () => {
  const { buildAtlasError } = await import('../atlas/error.ts')
  const good = {
    session: {
      provider: 'openai',
      model: 'gpt-realtime',
      voice: 'marin',
      secret: SECRET,
      expiresAt: '2026-12-05T12:02:00.000Z',
      transport: 'webrtc',
      limits: { maxCallSeconds: 600, silenceSeconds: 30 },
    },
  }

  provider(() => new Response(ANSWER))
  sessionReply = (body: { model?: string }) => {
    if (body.model) throw buildAtlasError('gone', 'voice_model_unavailable')

    return good
  }
  const before = requests.length
  const call = await connectLiveCall(
    'openai',
    { model: 'gone', voice: 'marin', language: 'en' },
    OFFER,
  )

  assert.equal(call.model, 'gpt-realtime')
  assert.deepEqual(
    requests.slice(before).map((request) => (request.body as { model?: string }).model),
    ['gone', undefined],
  )
  sessionReply = () => {
    throw buildAtlasError('limited', 'voice_calls_limited')
  }
  const again = requests.length

  await assert.rejects(connectLiveCall('openai', { model: 'gone', language: 'en' }, OFFER))
  assert.equal(requests.length, again + 1)
  sessionReply = good
})

test('the short credential goes only to the provider asked for and answered for', async () => {
  const session = (provider?: string) => ({
    session: {
      provider,
      model: 'gpt-realtime',
      voice: 'marin',
      secret: SECRET,
      transport: 'webrtc',
      limits: { maxCallSeconds: 600, silenceSeconds: 30 },
    },
  })
  const seen = provider(() => new Response(ANSWER))

  // The server answered for another provider, or for none: nothing is sent anywhere.
  for (const answered of ['google', 'xai', 'other', undefined]) {
    sessionReply = session(answered)
    await assert.rejects(
      connectLiveCall('openai', { language: 'en' }, OFFER),
      /voice_provider_unreachable/u,
    )
  }
  assert.equal(seen.length, 0)
  // A provider this app cannot call is refused before the server is even asked.
  const before = requests.length

  for (const asked of ['google', 'xai']) {
    sessionReply = session(asked)
    await assert.rejects(connectLiveCall(asked, { language: 'en' }, OFFER))
  }
  assert.equal(requests.length, before)
  assert.equal(seen.length, 0)
  sessionReply = session('openai')
  await connectLiveCall('openai', { language: 'en' }, OFFER)
  assert.deepEqual(
    seen.map((request) => request.url),
    ['https://api.openai.com/v1/realtime/calls'],
  )
})
