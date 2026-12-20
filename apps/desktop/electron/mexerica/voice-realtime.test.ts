import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const requests: { method: string; path: string; body?: unknown }[] = []
let reply: unknown = {
  options: {
    provider: 'openai',
    models: ['gpt-live-1.1', 'gpt-live-1'],
    defaultModel: 'gpt-live-1.1',
    voices: ['marin', 'cedar'],
    defaultVoice: 'marin',
  },
}

mock.module('./voice.ts', {
  namedExports: {
    INSECURE_SERVER: 'insecure',
    voiceChannels: {},
    voiceErrorFor: () => new Error('refused'),
    voiceRequest: async (method: string, path: string, body?: unknown) => {
      requests.push({ method, path, body })

      return reply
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

const { liveCallChannels, previewLiveVoice } = await import('./voice-realtime.ts')

function server(answer: () => Response) {
  const seen: { url: string; init?: RequestInit }[] = []

  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(input), init })

    return answer()
  }

  return seen
}

test('the window gets the live models and voices the server lists for the account', async () => {
  const options = await liveCallChannels['mexerica:liveCallOptions'](undefined, 'openai')

  assert.deepEqual(options, {
    provider: 'openai',
    models: ['gpt-live-1.1', 'gpt-live-1'],
    defaultModel: 'gpt-live-1.1',
    voices: ['marin', 'cedar'],
    defaultVoice: 'marin',
  })
  assert.deepEqual(requests.at(-1), {
    method: 'GET',
    path: '/mexerica-voice/realtime/openai/options',
    body: undefined,
  })
  reply = {
    options: {
      provider: 'google',
      models: ['gemini-4-live', 'gemini-3.8-live'],
      defaultModel: 'gemini-4-live',
      voices: ['Zephyr', 'Kore'],
      defaultVoice: 'Kore',
    },
  }
  assert.equal(
    (await liveCallChannels['mexerica:liveCallOptions'](undefined, 'google')).defaultVoice,
    'Kore',
  )
  assert.equal(requests.at(-1)?.path, '/mexerica-voice/realtime/google/options')
  reply = { options: { provider: 'openai', models: [], voices: ['marin'] } }
  await assert.rejects(liveCallChannels['mexerica:liveCallOptions'](undefined, 'openai'))
})

test('a voice preview asks for the picked model and voice and plays what comes back', async () => {
  const seen = server(
    () =>
      new Response(new Uint8Array([82, 73, 70, 70]), { headers: { 'content-type': 'audio/wav' } }),
  )
  const { type, audio } = await previewLiveVoice('openai', 'cedar', 'pt-BR', 'gpt-live-1')

  assert.equal(type, 'audio/wav')
  assert.deepEqual([...audio], [82, 73, 70, 70])
  assert.equal(seen[0]?.url, 'https://api.test/mexerica-voice/realtime/openai/preview')
  assert.equal(seen[0]?.init?.redirect, 'error')
  assert.deepEqual(JSON.parse(String(seen[0]?.init?.body)), {
    model: 'gpt-live-1',
    voice: 'cedar',
    language: 'pt-BR',
  })
})

test('a Gemini Live preview goes to the server like any other', async () => {
  const seen = server(
    () =>
      new Response(new Uint8Array([82, 73, 70, 70]), { headers: { 'content-type': 'audio/wav' } }),
  )

  await previewLiveVoice('google', 'Kore', 'pt-BR', 'gemini-4-live')
  assert.equal(seen[0]?.url, 'https://api.test/mexerica-voice/realtime/google/preview')
  assert.deepEqual(JSON.parse(String(seen[0]?.init?.body)), {
    model: 'gemini-4-live',
    voice: 'Kore',
    language: 'pt-BR',
  })
})

test('the live preview sends tone and pace without a Bot or a team', async () => {
  const seen = server(
    () => new Response(new Uint8Array([82]), { headers: { 'content-type': 'audio/wav' } }),
  )

  await previewLiveVoice('openai', 'marin', 'pt-BR', 'fixture-model', undefined, {
    tone: 'calm',
    pace: 'slow',
    botId: 'not sent',
    teamId: 'not sent',
  })
  assert.deepEqual(JSON.parse(String(seen[0]?.init?.body)), {
    voice: 'marin',
    model: 'fixture-model',
    language: 'pt-BR',
    tone: 'calm',
    pace: 'slow',
  })
})

test('a preview answer that is not audio is never played', async () => {
  server(() => new Response('<html>proxy</html>', { headers: { 'content-type': 'text/html' } }))
  await assert.rejects(previewLiveVoice('openai', 'cedar', 'en'), /voice_unreachable/u)
})

test('a provider this app cannot use is refused before the server is asked', async () => {
  const seen = server(() => new Response(null))
  const before = requests.length

  for (const asked of ['xai', 'other']) {
    await assert.rejects(liveCallChannels['mexerica:liveCallOptions'](undefined, asked))
    await assert.rejects(previewLiveVoice(asked, 'marin', 'en'))
  }
  assert.equal(requests.length, before)
  assert.equal(seen.length, 0)
})

test('leaving the screen stops a preview still waiting for the server', async () => {
  let seenSignal: AbortSignal | undefined

  globalThis.fetch = (_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      seenSignal = init?.signal ?? undefined
      seenSignal?.addEventListener('abort', () => reject(new Error('aborted')))
    })
  const asked = liveCallChannels['mexerica:liveCallPreview'](
    undefined,
    'preview-1',
    'openai',
    'cedar',
    'en',
  )

  await new Promise((resolve) => setTimeout(resolve, 0))
  liveCallChannels['mexerica:stopLiveCallPreview'](undefined, 'other-preview')
  assert.equal(seenSignal?.aborted, false)
  liveCallChannels['mexerica:stopLiveCallPreview'](undefined, 'preview-1')
  assert.equal(seenSignal?.aborted, true)
  await assert.rejects(asked, /voice_offline/u)
})
