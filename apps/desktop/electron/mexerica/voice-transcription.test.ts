import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

// The take goes out under the account that recorded it, with the AI sharing notice, never redirected.
const sent: { url: string; init: RequestInit }[] = []
let legacy = 0
let offersVoice = true
let account = { api: 'https://api.example.test', token: 'session', userId: 'person-a' }

mock.module('../main/account-leave-core.ts', {
  namedExports: {
    accountOf: (ctx: { userId: string; api: string }) => `${ctx.userId}@${ctx.api}`,
  },
})
mock.module('../atlas/voice.ts', {
  namedExports: {
    voiceTranscribe: async () => {
      legacy += 1

      return { text: 'antigo', language: null }
    },
  },
})
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ ...account, epoch: 1, signal: new AbortController().signal }),
    accountSignal: (current: { signal: AbortSignal }) => current.signal,
    stillCurrent: () => {},
  },
})
globalThis.fetch = (async (url: string, init: RequestInit) => {
  if (url.endsWith('/mexerica-voice/capabilities'))
    return new Response('{}', { status: offersVoice ? 200 : 404 })
  sent.push({ url, init })

  return new Response(JSON.stringify({ text: 'oi', language: 'pt' }), {
    headers: { 'content-type': 'application/json' },
  })
}) as typeof fetch

const { transcribeOnServer, transcribeWithProvider } = await import('./voice-transcription.ts')
const A = 'person-a@https://api.example.test'
const take = { filename: 'take.webm', bytes: new Uint8Array([1, 2, 3]), contentType: 'audio/webm' }

test('a take recorded under another account sends nothing', async () => {
  sent.length = 0
  account = { ...account, userId: 'person-b' }
  await assert.rejects(transcribeOnServer(A, 'team', take), /account changed/u)
  await assert.rejects(transcribeWithProvider(A, 'openai', take), /account changed/u)
  assert.equal(sent.length, 0)
  account = { ...account, userId: 'person-a' }
})

test('the server’s dictation carries the AI sharing notice and refuses redirects', async () => {
  sent.length = 0
  assert.deepEqual(await transcribeOnServer(A, 'team 1', take, 'Mexerica'), {
    text: 'oi',
    language: 'pt',
  })
  assert.equal(sent[0]?.url, 'https://api.example.test/teams/team%201/voice-transcriptions')
  assert.equal(sent[0]?.init.redirect, 'error')
  assert.ok((sent[0]?.init.headers as Record<string, string>)['x-nuphos-ai-consent-version'])
})

test('a provider take never goes to a plain HTTP server', async () => {
  sent.length = 0
  account = { ...account, api: 'http://api.example.test' }
  await assert.rejects(
    transcribeWithProvider('person-a@http://api.example.test', 'openai', take),
    /HTTPS/u,
  )
  assert.equal(sent.length, 0)
  account = { ...account, api: 'https://api.example.test' }
})

test('the same person on another server is another account', async () => {
  sent.length = 0
  account = { ...account, api: 'https://other.example.test' }
  await assert.rejects(transcribeOnServer(A, 'team', take), /account changed/u)
  assert.equal(sent.length, 0)
  account = { ...account, api: 'https://api.example.test' }
})

test('plain HTTP: a server with voice gets no recording, one without keeps the Nuphos request', async () => {
  sent.length = 0
  account = { ...account, api: 'http://api.example.test' }
  const here = 'person-a@http://api.example.test'

  offersVoice = true
  await assert.rejects(transcribeOnServer(here, 'team', take), /HTTPS/u)
  assert.equal(legacy, 0)
  offersVoice = false
  assert.equal((await transcribeOnServer(here, 'team', take)).text, 'antigo')
  assert.equal(legacy, 1)
  assert.equal(sent.length, 0)
  account = { ...account, api: 'https://api.example.test' }
})
