// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CONNECT_AI_PROVIDERS } from '../../../../src/mexerica/connect-ai/catalog.ts'

import { providerChecks } from './provider-checks.ts'

const apiKey = 'synthetic-discovery-key'
const other = { baseUrl: 'https://fixture.invalid/v1', protocol: 'openai-chat', apiKey } as const

function inputFor(id: string) {
  const card = CONNECT_AI_PROVIDERS.find((provider) => provider.id === id)

  assert(card)

  return { baseUrl: card.baseUrl, protocol: card.protocol, apiKey }
}

test('discovery refuses a sign-in credential before any request', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [] }))
  const signIn = ['sk', 'ant', 'oat01', 'example'].join('-')

  for (const input of [other, inputFor('openai'), inputFor('anthropic')]) {
    const result = await providerChecks('discover', { ...input, apiKey: signIn }, t.signal)

    assert.deepEqual(result, { status: 'key', completeness: 'unknown' })
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('missing scopes indicate restricted access, not authorization', async (t) => {
  const openai = inputFor('openai')
  let response = () =>
    Response.json({ error: { message: `Missing scopes: ${apiKey}` } }, { status: 403 })
  const fetch = t.mock.method(globalThis, 'fetch', async () => response())

  assert.deepEqual(await providerChecks('discover', openai, t.signal), {
    status: 'restricted',
    completeness: 'denied',
  })
  for (const action of ['key', 'list'] as const) {
    assert.deepEqual(await providerChecks(action, openai, t.signal), { status: 'restricted' })
  }
  assert.deepEqual(await providerChecks('discover', other, t.signal), {
    status: 'key',
    completeness: 'denied',
  })
  response = () =>
    Response.json(
      { error: { code: 'unsupported_country_region_territory', message: 'Missing scopes' } },
      { status: 403 },
    )
  assert.deepEqual(await providerChecks('discover', openai, t.signal), {
    status: 'api',
    completeness: 'unknown',
  })
  assert.equal(fetch.mock.callCount(), 5)
})

test('a denied or failed refresh does not query anonymously or report fallback models as observed', async (t) => {
  const vercel = inputFor('vercel-ai-gateway')
  const impossibl = inputFor('impossibl')
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert(url.startsWith(vercel.baseUrl) || url.startsWith(impossibl.baseUrl))

    return new Response(null, { status: url.startsWith(vercel.baseUrl) ? 403 : 502 })
  })

  assert.deepEqual(await providerChecks('discover', vercel, t.signal), {
    status: 'key',
    completeness: 'denied',
  })
  assert.deepEqual(await providerChecks('discover', impossibl, t.signal), {
    status: 'api',
    completeness: 'unknown',
  })
  assert.equal(fetch.mock.callCount(), 2)
})

test('invalid or conflicting metadata cannot turn into a positive operation claim', async (t) => {
  const input = inputFor('xai')
  const plain = 'fixture-conflicted'
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
    switch (new URL(url).pathname) {
      case '/v1/models':
        return Response.json({ data: [{ id: plain }, { id: apiKey }] })
      case '/v1/image-generation-models':
        return Response.json({ models: [{ id: plain }] })
      case '/v1/language-models':
        return Response.json({
          models: [{ id: plain, input_modalities: ['text'], output_modalities: ['text'] }],
        })
      default:
        return Response.json({ models: [] })
    }
  })

  assert.deepEqual(await providerChecks('discover', input, t.signal), {
    status: 'ok',
    completeness: 'partial',
    models: [plain],
  })
  assert.equal(fetch.mock.callCount(), 4)
})

test('OpenAI ID-only listings neither classify specialists nor imply conversation', async (t) => {
  const data = [{ id: 'gpt-fixture' }, { id: 'gpt-image-fixture' }]

  t.mock.method(globalThis, 'fetch', async () => Response.json({ data }))
  assert.deepEqual(await providerChecks('discover', inputFor('openai'), t.signal), {
    status: 'ok',
    completeness: 'complete',
    models: data.map(({ id }) => id),
  })
})

test('empty and unreadable lists are distinguishable and abort discards any in-flight result', async (t) => {
  const controller = new AbortController()
  let reply = () => Response.json({ data: [] })
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply())
  const check = (signal = controller.signal) => providerChecks('discover', other, signal)

  assert.deepEqual(await check(), { status: 'ok', completeness: 'complete', models: [] })
  reply = () => new Response('not json')
  assert.deepEqual(await check(), { status: 'api', completeness: 'unknown' })
  reply = () => Response.json({ data: [], error: { message: 'permission denied' } })
  assert.deepEqual(await check(), { status: 'api', completeness: 'unknown' })
  reply = () => Response.json({ data: [], padding: 'x'.repeat(1024 * 1024) })
  assert.deepEqual(await check(), { status: 'api', completeness: 'unknown' })
  reply = () => {
    controller.abort()

    return Response.json({ data: [{ id: 'not-observed' }] })
  }
  assert.deepEqual(await check(), { status: 'unreached', completeness: 'unknown' })
  assert.equal(fetch.mock.callCount(), 5)
})
