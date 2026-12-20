import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

// The take goes out under the account that recorded it, with the AI sharing notice, never redirected.
const sent: { url: string; init: RequestInit }[] = []
let calls = 0
let account = { api: 'https://api.example.test', token: 'session', userId: 'person-a' }

mock.module('../main/account-leave-core.ts', {
  namedExports: {
    accountOf: (ctx: { userId: string; api: string }) => `${ctx.userId}@${ctx.api}`,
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
  calls += 1
  sent.push({ url, init })

  return new Response(JSON.stringify({ text: 'oi', language: 'pt' }), {
    headers: { 'content-type': 'application/json' },
  })
}) as typeof fetch

const { transcribeAsNuphos, transcribeOnServer, transcribeWithProvider } =
  await import('./voice-transcription.ts')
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
  assert.ok((sent[0]?.init.headers as Record<string, string>)['x-mexerica-ai-consent-version'])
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

test('plain HTTP: the server dictation sends nothing, not even the session token', async () => {
  sent.length = 0
  calls = 0
  account = { ...account, api: 'http://api.example.test' }
  await assert.rejects(
    transcribeOnServer('person-a@http://api.example.test', 'team', take),
    /HTTPS/u,
  )
  assert.equal(sent.length, 0)
  assert.equal(calls, 0)
  account = { ...account, api: 'https://api.example.test' }
})

test('Nuphos dictation on plain HTTP goes out only under the account that recorded it', async () => {
  const was = account
  let nuphos = 0

  account = { api: 'http://api.example.test', token: 'session', userId: 'person-a' }
  assert.equal(
    await transcribeAsNuphos('person-a@http://api.example.test', async () => {
      nuphos += 1

      return nuphos
    }),
    1,
  )
  account = { api: 'http://api.example.test', token: 'session', userId: 'person-b' }
  await assert.rejects(
    transcribeAsNuphos('person-a@http://api.example.test', async () => {
      nuphos += 1

      return nuphos
    }),
    /account changed/u,
  )
  assert.equal(nuphos, 1)
  account = was
})

test("a provider take carries its length in whole seconds, and only the person's own", async () => {
  sent.length = 0
  await transcribeWithProvider(A, 'openai', { ...take, seconds: 12.4 })
  await transcribeWithProvider(A, 'openai', take)
  await transcribeWithProvider(A, 'openai', { ...take, seconds: Number.NaN })
  await transcribeOnServer(A, 'team', { ...take, seconds: 9 } as typeof take)
  const seconds = sent.map(({ init }) => (init.body as FormData).get('seconds'))

  assert.deepEqual(seconds, ['12', null, null, null])
})

test('dictation sends only the reserve version and revision, and never attaches them to Muse', async () => {
  const fetch = globalThis.fetch
  const sent: FormData[] = []

  globalThis.fetch = (_url, init) => {
    assert.equal(init?.redirect, 'error')
    sent.push(init?.body as FormData)

    return Promise.resolve(
      new Response(JSON.stringify({ text: 'fixture', language: 'pt' }), {
        headers: { 'content-type': 'application/json', 'x-mexerica-voice-reserve': 'used' },
      }),
    )
  }
  try {
    const opted = await transcribeWithProvider(
      A,
      'elevenlabs',
      { ...take, seconds: 2 },
      'sample words',
      'active',
    )
    const muse = await transcribeWithProvider(A, 'meta', take, undefined, 'active')

    assert.deepEqual(
      [...sent[0].keys()],
      ['provider', 'seconds', 'reserveVersion', 'reserveRevision', 'prompt', 'file'],
    )
    assert.equal(sent[0].get('reserveVersion'), '1')
    assert.equal(sent[0].get('reserveRevision'), 'active')
    assert.equal(opted.reserveUsed, true)
    assert.equal(sent[1].has('reserveRevision'), false)
    assert.equal(muse.reserveUsed, undefined)
  } finally {
    globalThis.fetch = fetch
  }
})

test('discarding opted-in dictation aborts the HTTP request without sending a second one', async () => {
  const fetch = globalThis.fetch
  const stop = new AbortController()
  let attempts = 0

  globalThis.fetch = (_url, init) => {
    attempts += 1
    const signal = init?.signal

    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      stop.abort()
    })
  }
  try {
    await assert.rejects(
      transcribeWithProvider(A, 'elevenlabs', take, undefined, 'active', stop.signal),
    )
    assert.equal(attempts, 1)
  } finally {
    globalThis.fetch = fetch
  }
})
