// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { startCompatibleProviderBridge } from './compatible-provider-bridge.ts'

import type { ModelCallUsage } from './engine/responses-turn-usage.ts'

const baseUrl = 'https://api.anthropic.com/v1'
const model = 'claude-haiku-5-5'
const usage = {
  service_tier: 'standard',
  input_tokens: 50_000,
  cache_read_input_tokens: 40_000,
  cache_creation_input_tokens: 10_000,
  cache_creation: { ephemeral_5m_input_tokens: 5_000, ephemeral_1h_input_tokens: 5_000 },
}
const message = {
  type: 'message',
  model,
  content: [],
  stop_reason: 'end_turn',
  usage: { ...usage, output_tokens: 1_000 },
}
const frame = <T extends { type: string }>(event: T) =>
  `event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`
const start = frame({
  type: 'message_start',
  message: { ...message, stop_reason: null, usage: { ...usage, output_tokens: 1 } },
})
const delta = (output: number, extra: Record<string, unknown> = {}) =>
  frame({
    type: 'message_delta',
    delta: { stop_reason: 'end_turn' },
    usage: { output_tokens: output, ...extra },
  })
const nullCache = {
  cache_read_input_tokens: null,
  cache_creation_input_tokens: null,
  cache_creation: null,
}
const nullSplit = { ephemeral_5m_input_tokens: null, ephemeral_1h_input_tokens: null }
const stop = frame({ type: 'message_stop' })
const payload = {
  model,
  max_tokens: 2_000,
  system: 'Decision: keep the original wording.',
  messages: [{ role: 'user', content: 'Source: maintenance notes, section 2.' }],
}
const connection = {
  protocol: 'anthropic-messages',
  baseUrl,
  models: [model],
  key: async () => 'synthetic-fixture-key',
} as const

function post(bridge: Awaited<ReturnType<typeof startCompatibleProviderBridge>>) {
  const local = fetch
  const key = bridge.localSession()

  return (body: Record<string, unknown> = payload) =>
    local(`${bridge.origin}/messages`, {
      method: 'POST',
      headers: { 'x-api-key': key },
      body: JSON.stringify(body),
    })
}

test('official Anthropic records one receipt per POST from JSON and cumulative SSE without rewriting data', async (t) => {
  const calls: ModelCallUsage[] = []
  const bridge = await startCompatibleProviderBridge({
    ...connection,
    onModelCall: (call) => calls.push(call),
  })
  const send = post(bridge)
  const stream =
    start +
    delta(600, { cache_creation: nullSplit }) +
    delta(1_000, { input_tokens: null, ...nullCache }) +
    stop
  const dispatched: number[] = []

  t.after(() => bridge.close())
  t.mock.method(globalThis, 'fetch', (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    dispatched.push(Date.now())
    assert.equal(url, `${baseUrl}/messages`)
    assert.equal(options?.redirect, 'manual')
    assert.equal(new Headers(options?.headers).get('anthropic-version'), '2023-06-01')
    assert.equal(options?.body, JSON.stringify({ ...payload, stream: dispatched.length === 2 }))

    return Promise.resolve(
      dispatched.length === 1
        ? Response.json(message)
        : new Response(stream, {
            headers: { 'content-type': 'text/event-stream' },
          }),
    )
  })

  const before = Date.now()

  assert.deepEqual(await (await send({ ...payload, stream: false })).json(), message)
  assert.equal(await (await send({ ...payload, stream: true })).text(), stream)
  await setImmediate()
  assert.equal(calls.length, 2)
  assert.notEqual(calls[0]?.id, calls[1]?.id)
  const expected = {
    route: 'anthropic-messages',
    modelId: model,
    outcome: 'completed',
    newInputTokens: 50_000,
    inputTokens: 100_000,
    cacheReadTokens: 40_000,
    cacheWriteTokens: 10_000,
    outputTokens: 1_000,
    totalTokens: 101_000,
    cacheWrite5mTokens: 5_000,
    cacheWrite1hTokens: 5_000,
    pricingContext: 'anthropic-standard-local-tools',
  }

  for (const [index, { id, dispatchedAt, ...call }] of calls.entries()) {
    const observed = dispatched[index]

    assert.notEqual(observed, undefined)
    assert.match(id, /^[a-f0-9-]{36}$/u)
    assert.ok(dispatchedAt >= before && dispatchedAt <= (observed ?? 0))
    assert.deepEqual(call, expected)
  }
})

test('JSON and SSE record observed totals when Anthropic omits cache counters or returns null', async (t) => {
  const calls: ModelCallUsage[] = []
  const bridge = await startCompatibleProviderBridge({
    ...connection,
    onModelCall: (call) => calls.push(call),
  })
  const send = post(bridge)
  const small = { ...message, usage: { input_tokens: 25, output_tokens: 15 } }
  const begin = frame({
    type: 'message_start',
    message: { ...small, stop_reason: null, usage: { input_tokens: 25, output_tokens: 1 } },
  })
  const stream = (events: string) =>
    new Response(begin + events + stop, { headers: { 'content-type': 'text/event-stream' } })
  const valid = [
    Response.json(small),
    Response.json({ ...small, usage: { ...small.usage, ...nullCache } }),
    Response.json({ ...small, usage: { ...small.usage, cache_creation: nullSplit } }),
    stream(delta(15)),
    stream(delta(15) + delta(15, { output_tokens: null, input_tokens: null, ...nullCache })),
  ]
  const responses = [
    ...valid,
    Response.json({
      ...small,
      usage: {
        ...small.usage,
        cache_read_input_tokens: -1,
        cache_creation_input_tokens: '0',
      },
    }),
    Response.json({
      ...small,
      usage: {
        ...small.usage,
        cache_creation: { ephemeral_5m_input_tokens: -1, ephemeral_1h_input_tokens: 0 },
      },
    }),
  ]
  const attempts = responses.length

  t.after(() => bridge.close())
  t.mock.method(globalThis, 'fetch', async () => responses.shift())

  for (let i = 0; i < attempts; i++) {
    const reply = await send({ ...payload, service_tier: 'standard_only' })

    assert.equal(reply.status, 200)
    await reply.text()
  }
  await setImmediate()

  const measured = {
    inputTokens: 25,
    newInputTokens: 25,
    outputTokens: 15,
    totalTokens: 40,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    pricingContext: 'anthropic-standard-local-tools',
  }

  assert.equal(calls.length, attempts)
  for (const call of calls.slice(0, valid.length)) assert.partialDeepStrictEqual(call, measured)
  for (const call of calls.slice(valid.length)) {
    assert.equal(call.inputTokens, undefined)
    assert.equal(call.cacheWriteTokens, undefined)
    assert.equal(call.totalTokens, undefined)
    assert.ok(!('pricingContext' in call))
  }
  assert.equal(calls[valid.length]?.cacheReadTokens, undefined)
})

test('a long Anthropic request reaches the provider with decisions and sources intact', async (t) => {
  const olderHaiku = 'claude-haiku-4-5-20251001'
  const bridge = await startCompatibleProviderBridge({ ...connection, models: [olderHaiku] })
  const send = post(bridge)
  const body = { ...payload, model: olderHaiku, max_tokens: 8_192 }
  const bytes = 180_097
  const padding = 'x'.repeat(bytes - Buffer.byteLength(JSON.stringify(body)))
  const original = { ...body, system: body.system + padding }
  let dispatched = 0

  t.after(() => bridge.close())
  t.mock.method(
    globalThis,
    'fetch',
    async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
      dispatched++
      assert.equal(url, `${baseUrl}/messages`)
      assert.equal(options?.body, JSON.stringify(original))

      return Response.json({ ...message, model: olderHaiku })
    },
  )
  assert.equal(Buffer.byteLength(JSON.stringify(original)), bytes)
  const reply = await send(original)

  assert.equal(reply.status, 200)
  assert.deepEqual(await reply.json(), { ...message, model: olderHaiku })
  assert.equal(dispatched, 1)
})

test('proxy and tool probes do not create Anthropic conversation receipts', async (t) => {
  const calls: ModelCallUsage[] = []
  const onModelCall = (call: ModelCallUsage) => calls.push(call)
  const proxy = await startCompatibleProviderBridge({
    ...connection,
    baseUrl: 'https://proxy.example.invalid/v1',
    onModelCall,
  })
  const tools = await startCompatibleProviderBridge({
    ...connection,
    operation: 'tools',
    onModelCall,
  })
  const proxyPost = post(proxy)
  const toolsPost = post(tools)

  t.after(() => {
    proxy.close()
    tools.close()
  })
  t.mock.method(globalThis, 'fetch', async () => Response.json(message))
  assert.deepEqual(await (await proxyPost()).json(), message)
  assert.deepEqual(await (await toolsPost()).json(), message)
  assert.deepEqual(calls, [])
})

test('only confirmed standard Anthropic text usage qualifies for the standard tariff', async (t) => {
  const calls: ModelCallUsage[] = []
  const bridge = await startCompatibleProviderBridge({
    ...connection,
    onModelCall: (call) => calls.push(call),
  })
  const send = post(bridge)
  const fixtures = [
    { request: {}, reported: { service_tier: 'priority' } },
    { request: {}, reported: { service_tier: undefined } },
    { request: { service_tier: 'standard_only' }, reported: { service_tier: undefined } },
    { request: {}, reported: { server_tool_use: { web_search_requests: 1 } } },
    { request: {}, reported: { server_tool_use: 'unknown' } },
  ]
  const reported = fixtures.map((fixture) => fixture.reported)

  t.after(() => bridge.close())
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ...message, usage: { ...message.usage, ...reported.shift() } }),
  )
  for (const { request, reported: counters } of fixtures)
    assert.equal(
      await (await send({ ...payload, ...request })).text(),
      JSON.stringify({ ...message, usage: { ...message.usage, ...counters } }),
    )
  await setImmediate()

  assert.equal(calls.length, fixtures.length)
  assert.deepEqual(
    calls.map((call) => 'pricingContext' in call),
    [false, false, true, false, false],
  )
  assert.ok(calls.every((call) => call.inputTokens === 100_000 && call.outputTokens === 1_000))
})

test('interrupted Anthropic streams retain observed usage without estimating cost or reporting twice', async (t) => {
  const calls: ModelCallUsage[] = []
  const bridge = await startCompatibleProviderBridge({
    ...connection,
    onModelCall: (call) => calls.push(call),
  })
  const send = post(bridge)
  const error = frame({ type: 'error' })
  const responses = [
    new Response(start + stop, { headers: { 'content-type': 'text/event-stream' } }),
    new Response(start + delta(600) + error, { headers: { 'content-type': 'text/event-stream' } }),
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(start + delta(600)))
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    ),
  ]

  t.after(() => bridge.close())
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  assert.equal(await (await send()).text(), start + stop)
  assert.equal(await (await send()).text(), start + delta(600) + error)
  const ongoing = await send()

  assert.ok(ongoing.body)
  const reader = ongoing.body.getReader()
  let seen = ''

  while (seen !== start + delta(600)) {
    const { value, done } = await reader.read()

    assert.ok(!done && value)
    seen += Buffer.from(value).toString('utf8')
  }
  bridge.close()
  await setImmediate()
  assert.equal(calls.length, 3)
  assert.deepEqual(
    calls.map((call) => [call.outcome, call.inputTokens, call.outputTokens]),
    [
      ['failed', 100_000, undefined],
      ['failed', 100_000, 600],
      ['cancelled', 100_000, 600],
    ],
  )
  assert.ok(calls.every((call) => !('pricingContext' in call)))
})
