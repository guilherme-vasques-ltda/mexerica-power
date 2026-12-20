// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { compatibleHeaders, startCompatibleProviderBridge } from './compatible-provider-bridge.ts'
import { proveTool } from './engine/tool-proof.ts'

const opus = 'claude-opus-4-5-20251101'
const alias = 'claude-opus-4-5'
const other = 'claude-opus-4-6'
const cutoff = Date.parse('2027-01-22T00:00:00Z')
const direct = 'https://api.anthropic.com/v1'
const protocol = 'anthropic-messages'
const key = 'fixture-auth-for-provider'

test('direct chats stop at the cutoff without replacing the effective model or its history', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: cutoff - 1 })
  const localFetch = fetch
  const sent: unknown[] = []
  const models = Object.freeze([other, alias, opus])
  let clockAfterKeyRead = cutoff - 1
  const bridge = await startCompatibleProviderBridge({
    protocol,
    baseUrl: `${direct}/`,
    models,
    key: async () => {
      await Promise.resolve()
      t.mock.timers.setTime(clockAfterKeyRead)

      return key
    },
  })

  t.after(() => bridge.close())
  t.mock.method(globalThis, 'fetch', (url: string, options?: RequestInit) => {
    assert.equal(url, `${direct}/messages`)
    assert.ok(typeof options?.body === 'string')
    sent.push(JSON.parse(options.body))

    return Promise.resolve(Response.json({ content: [] }))
  })
  const headers = compatibleHeaders(protocol, bridge.localSession())
  const messages = [{ role: 'user', content: 'Earlier history' }]
  const post = (model: string, route = '/messages') =>
    localFetch(bridge.origin + route, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages }),
    })

  for (const model of [opus, alias]) {
    const reply = await post(model)

    assert.equal(reply.status, 200)
    await reply.json()
  }
  assert.deepEqual(sent, [
    { model: opus, messages },
    { model: alias, messages },
  ])

  clockAfterKeyRead = cutoff
  for (const model of [alias, opus]) {
    const reply = await post(model, '/messages?beta=true')

    assert.equal(reply.status, 410)
    assert.deepEqual(await reply.json(), {
      error: { message: 'Compatible provider request failed.', code: 'model_retired' },
    })
  }
  assert.equal(sent.length, 2)
  assert.deepEqual(models, [other, alias, opus])

  clockAfterKeyRead = cutoff + 1
  const next = await post(other)

  assert.equal(next.status, 200)
  await next.json()
  assert.deepEqual(sent, [
    { model: opus, messages },
    { model: alias, messages },
    { model: other, messages },
  ])
})

test('the same model ID still follows a gateway or a non-Messages route', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: cutoff + 1 })
  const localFetch = fetch
  const seen: string[] = []

  t.mock.method(globalThis, 'fetch', (url: string) => {
    seen.push(url)

    return Promise.resolve(Response.json({ content: [] }))
  })
  for (const [baseUrl, api, route] of [
    ['https://gateway.example.invalid/v1', protocol, '/messages'],
    ['https://api.anthropic.com.example.invalid/v1', protocol, '/messages'],
    [direct, 'openai-chat', '/chat/completions'],
  ] as const) {
    const bridge = await startCompatibleProviderBridge({
      protocol: api,
      baseUrl,
      models: [alias],
      key: () => Promise.resolve(key),
    })

    t.after(() => bridge.close())
    const reply = await localFetch(bridge.origin + route, {
      method: 'POST',
      headers: compatibleHeaders(api, bridge.localSession()),
      body: JSON.stringify({ model: alias }),
    })

    assert.equal(reply.status, 200)
    await reply.json()
  }
  assert.deepEqual(seen, [
    'https://gateway.example.invalid/v1/messages',
    'https://api.anthropic.com.example.invalid/v1/messages',
    `${direct}/chat/completions`,
  ])
})

test('a tool test on the direct API still reports the provider response', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: cutoff + 1 })
  const localFetch = fetch
  let upstream = 0

  t.mock.method(globalThis, 'fetch', (url: string, options?: RequestInit) => {
    if (new URL(url).protocol === 'http:') return localFetch(url, options)
    assert.equal(url, `${direct}/messages`)
    upstream++

    return Promise.resolve(new Response('{"error":"fixture"}', { status: 401 }))
  })

  assert.equal(
    await proveTool({ protocol, baseUrl: direct, model: alias, apiKey: key }, t.signal),
    'key',
  )
  assert.equal(upstream, 1)
})
