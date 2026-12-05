import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

// The take goes out under the account that recorded it, with the AI sharing notice, never redirected.
const sent: { url: string; init: RequestInit }[] = []
let account = { api: 'https://api.example.test', token: 'session', userId: 'person-a' }

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ ...account, epoch: 1, signal: new AbortController().signal }),
    accountSignal: (current: { signal: AbortSignal }) => current.signal,
    stillCurrent: () => {},
  },
})
globalThis.fetch = (async (url: string, init: RequestInit) => {
  sent.push({ url, init })

  return new Response(JSON.stringify({ text: 'oi', language: 'pt' }), {
    headers: { 'content-type': 'application/json' },
  })
}) as typeof fetch

const { transcribeOnServer, transcribeWithProvider } = await import('./voice-transcription.ts')
const take = { filename: 'take.webm', bytes: new Uint8Array([1, 2, 3]), contentType: 'audio/webm' }

test('a take recorded under another account sends nothing', async () => {
  sent.length = 0
  account = { ...account, userId: 'person-b' }
  await assert.rejects(transcribeOnServer('person-a', 'team', take), /account changed/u)
  await assert.rejects(transcribeWithProvider('person-a', 'openai', take), /account changed/u)
  assert.equal(sent.length, 0)
  account = { ...account, userId: 'person-a' }
})

test('the server’s dictation carries the AI sharing notice and refuses redirects', async () => {
  sent.length = 0
  assert.deepEqual(await transcribeOnServer('person-a', 'team 1', take, 'Mexerica'), {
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
  await assert.rejects(transcribeWithProvider('person-a', 'openai', take), /HTTPS/u)
  assert.equal(sent.length, 0)
  account = { ...account, api: 'https://api.example.test' }
})
