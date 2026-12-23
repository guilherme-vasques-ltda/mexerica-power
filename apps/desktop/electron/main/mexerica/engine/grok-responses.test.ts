import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'

import { MODEL_PROFILE_SCHEMA_VERSION } from '../../../../shared/mexerica/model-profile/index.ts'

import { createGrokResponses } from './grok-responses.ts'
import { setup } from './test-host.ts'
import { TOOL_EXCHANGE_VERSION } from './tool-exchange-contract.ts'

import type {
  CapabilityClaim,
  CapabilityInput,
  Operation,
} from '../../../../shared/mexerica/model-profile/index.ts'
import type { NativeTool, ToolDispatch } from './tool-exchange-contract.ts'
import type { TestContext } from 'node:test'

const baseUrl = 'https://api.grok.com/v1'
const model = 'grok-4.7'
const credential = 'fixture-provider-key-0123456789'
const now = '2026-12-20T00:00:00Z'
const expiresAt = '2026-12-21T00:00:00Z'
const scope = {
  team: 'team',
  person: 'person',
  target: { kind: 'device', reference: 'device' },
  binding: 'binding',
  bindingRevision: '1',
  credentialRevision: '1',
  termsRevision: '1',
} as const
const delivery = { client: 'fixture', adapter: '1', session: 'fixture' }
const claim = (kind: CapabilityClaim['evidence'][number]['kind']): CapabilityClaim => ({
  status: 'yes',
  evidence: [{ kind, reference: `fixture:${kind}`, observedAt: now }],
})
const terminal = (output: unknown[], extra: Record<string, unknown> = {}) =>
  Response.json({
    id: 'remote-response-fixture',
    model,
    status: 'completed',
    usage: {
      input_tokens: 20,
      output_tokens: 5,
      total_tokens: 25,
      input_tokens_details: { cached_tokens: 3 },
      output_tokens_details: { reasoning_tokens: 0 },
      cost_in_usd_ticks: 0,
    },
    output,
    ...extra,
  })
const message = (text: string) => ({
  type: 'message',
  role: 'assistant',
  content: [{ type: 'output_text', text, annotations: [] }],
})
const call = (id: string, number: number) => ({
  type: 'function_call',
  id: `remote-${id}`,
  call_id: id,
  name: 'fixture',
  arguments: JSON.stringify({ number }),
})
const image = {
  mime: 'image/png',
  bytes: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==',
    'base64',
  ),
} as const

function fixture(t: TestContext, extra: Partial<Parameters<typeof createGrokResponses>[0]> = {}) {
  const { host, id, file } = setup(t)
  const requests: Record<string, unknown>[] = []
  const calls: ToolDispatch[] = []
  const usage: unknown[] = []
  const text: string[] = []
  const outcomes: ((signal: AbortSignal) => Response | Promise<Response>)[] = []
  const revoked = new Set<Operation>()
  let isImageAuthorized = true
  let validResult = true
  const tool: NativeTool = {
    definition: {
      name: 'fixture',
      libraryRevision: '1',
      inputSchema: {
        type: 'object',
        properties: { number: { type: 'integer' } },
        required: ['number'],
        additionalProperties: false,
      },
      output: 'json',
      outputSchema: { type: 'integer' },
      consentRequired: true,
    },
    async run(dispatch) {
      calls.push(dispatch)

      return {
        version: dispatch.version,
        key: dispatch.key,
        name: dispatch.name,
        outcome: 'returned',
        output: 'json',
        value: validResult ? (dispatch.arguments as { number: number }).number : 'invalid',
      }
    },
  }
  const profile = (operation: Operation) =>
    ({
      scope,
      delivery,
      observation: {
        schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
        identity: { provider: 'xai', channel: 'responses', model, operation },
        scope,
        observedAt: now,
        expiresAt,
        authorization: revoked.has(operation)
          ? { status: 'no', evidence: [] }
          : claim('authorization'),
        proofs: [
          {
            schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
            identity: { provider: 'xai', channel: 'responses', model, operation },
            scope,
            delivery,
            observedAt: now,
            expiresAt,
            kind: 'tool-call',
            outcome: 'supported',
            reference: 'fixture-proof',
            cost: 'free',
          },
        ],
      },
      implementation: claim('implementation'),
      policy: claim('policy'),
      choice: claim('choice'),
    }) satisfies Omit<CapabilityInput, 'identity' | 'now' | 'request' | 'profile'>
  const options: Parameters<typeof createGrokResponses>[0] = {
    peerVersion: TOOL_EXCHANGE_VERSION,
    authority: () => scope,
    profile,
    now: () => Date.parse(now),
    tools: [tool],
    authorizeTool: () => true,
    approval: ({ version, key, name }: ToolDispatch) =>
      ({ version, key, name, decision: 'granted' }) as const,
    image,
    authorizeImage: () => isImageAuthorized,
    reportUsage: (record: unknown) => usage.push(record),
    send: (async (url, init) => {
      const index = requests.push({}) - 1

      assert.equal(url, `${baseUrl}/responses`)
      assert.equal(init?.method, 'POST')
      assert.equal(init?.redirect, 'error')
      assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${credential}`)
      requests[index] = JSON.parse(String(init?.body))
      const next = outcomes.shift()

      assert.ok(next, 'unexpected POST')
      assert.ok(init?.signal)

      return next(init.signal)
    }) satisfies typeof fetch,
    ...extra,
  }
  const turn = {
    conversation: 'fixture-conversation',
    prompt: 'fixture prompt',
    systemPrompt: 'fixture system prompt',
    text: (part: string) => text.push(part),
  }
  const adapter = createGrokResponses(options)

  return {
    id,
    file,
    host,
    adapter,
    turn,
    options,
    requests,
    calls,
    usage,
    text,
    outcomes,
    revoked,
    denyImage: () => {
      isImageAuthorized = false
    },
    invalidateResult: () => {
      validResult = false
    },
    connect: (url = baseUrl) =>
      host.connect(id, { protocol: 'openai-chat', baseUrl: url, model }, credential),
  }
}

test('Grok replays locally validated results for two same-name calls, with usage per POST', async (t) => {
  const f = fixture(t)
  const reasoning = {
    type: 'reasoning',
    id: 'reasoning-fixture',
    summary: [],
    encrypted_content: 'opaque-fixture',
  }

  await f.connect()
  f.outcomes.push(
    () => terminal([reasoning, call('first', 1), call('second', 2)]),
    () => terminal([message('done')]),
  )
  await f.host.turnWithToolExchange(f.id, f.turn, f.adapter.start)
  assert.deepEqual(
    f.calls.map(({ key }) => key.callId),
    ['first', 'second'],
  )
  assert.notEqual(f.calls[0].key.requestRevision, f.calls[1].key.requestRevision)
  assert.deepEqual(f.text, ['done'])
  assert.equal(f.adapter.resume(), undefined)
  assert.equal(f.requests.length, 2)
  for (const post of f.requests) {
    assert.equal(post.store, false)
    assert.equal(post.model, model)
    assert.equal(post.instructions, f.turn.systemPrompt)
    assert.equal('previous_response_id' in post, false)
    assert.equal('conversation' in post, false)
    assert.deepEqual(post.include, ['reasoning.encrypted_content'])
    assert.doesNotMatch(JSON.stringify(post), /remote-response-fixture/)
  }
  const input = f.requests[0].input as Record<string, unknown>[]

  assert.deepEqual(input, [
    {
      role: 'user',
      content: [
        { type: 'input_text', text: f.turn.prompt },
        {
          type: 'input_image',
          image_url: `data:${image.mime};base64,${image.bytes.toString('base64')}`,
        },
      ],
    },
  ])
  assert.deepEqual((f.requests[1].input as unknown[]).slice(1), [
    reasoning,
    call('first', 1),
    call('second', 2),
    { type: 'function_call_output', call_id: 'first', output: '1' },
    { type: 'function_call_output', call_id: 'second', output: '2' },
  ])
  assert.equal(f.usage.length, 2)
  const ids = new Set<string>()

  for (const value of f.usage) {
    const { id, ...rest } = value as { id: string }

    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u)
    ids.add(id)
    assert.deepEqual(rest, {
      route: 'xai-responses',
      modelId: model,
      dispatchedAt: Date.parse(now),
      outcome: 'completed',
      inputTokens: 20,
      outputTokens: 5,
      totalTokens: 25,
      cacheReadTokens: 3,
      cacheWriteTokens: null,
      reasoningTokens: 0,
      costInUsdTicks: 0,
    })
  }
  assert.equal(ids.size, 2)
})

test('remote endpoints, incompatible peers, unauthorized operations and unverified programs never POST', async (t) => {
  const cases = ['gateway', 'peer', 'chat', 'describe', 'tools', 'image grant', 'program'] as const

  for (const gate of cases)
    await t.test(gate, async (t) => {
      const f = fixture(t, gate === 'peer' ? { peerVersion: undefined } : {})

      await f.connect(gate === 'gateway' ? 'https://example.invalid/v1' : baseUrl)
      if (gate === 'chat' || gate === 'describe' || gate === 'tools') f.revoked.add(gate)
      if (gate === 'image grant') f.denyImage()
      if (gate === 'program') writeFileSync(f.file, 'bad program')
      await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.start))
      assert.deepEqual(f.requests, [])
      assert.deepEqual(f.calls, [])
      assert.deepEqual(f.usage, [])
    })
})

test('invalid tool results cannot escape the executor and cannot be retried as unsent', async (t) => {
  const f = fixture(t)

  await f.connect()
  f.invalidateResult()
  f.outcomes.push(() => terminal([call('first', 1)]))
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.start))
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.resume()!))
  assert.equal(f.requests.length, 1)
  assert.equal(f.calls.length, 1)
  assert.equal(f.usage.length, 1)
  assert.deepEqual(f.text, [])
})

test('cancelling a continuation keeps local receipts; resuming does not run tools again', async (t) => {
  const f = fixture(t)
  const cancelled = new AbortController()
  const phase = new EventEmitter()

  await f.connect()
  f.outcomes.push(
    () => terminal([call('first', 1)]),
    (signal) => {
      phase.emit('sent')

      return once(signal, 'abort').then(() => {
        throw new Error('aborted fixture')
      })
    },
    () => terminal([message('resumed')]),
  )
  const sent = once(phase, 'sent')
  const stopped = assert.rejects(
    f.host.turnWithToolExchange(f.id, { ...f.turn, signal: cancelled.signal }, f.adapter.start),
  )

  await sent
  cancelled.abort()
  await stopped
  const resume = f.adapter.resume()!

  await assert.rejects(f.host.turnWithToolExchange(f.id, { ...f.turn, prompt: 'other' }, resume))
  assert.equal(f.requests.length, 2)
  await f.host.turnWithToolExchange(f.id, f.turn, resume)
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, resume))
  assert.equal(f.calls.length, 1)
  assert.deepEqual(f.requests[1], f.requests[2])
  assert.deepEqual(f.text, ['resumed'])
  assert.deepEqual(
    f.usage.map((value) => (value as { outcome: string }).outcome),
    ['completed', 'cancelled', 'completed'],
  )
})

test('re-checks the media grant and local engine proof before resuming a POST', async (t) => {
  const f = fixture(t)
  const bytes = readFileSync(f.file)

  await f.connect()
  f.outcomes.push(
    () => terminal([call('first', 1)]),
    () => new Response(null, { status: 503 }),
  )
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.start))
  writeFileSync(f.file, 'bad program')
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.resume()!))
  writeFileSync(f.file, bytes)
  f.denyImage()
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.resume()!))
  assert.equal(f.requests.length, 2)
  assert.equal(f.calls.length, 1)
  assert.equal(f.usage.length, 2)
})

test('checks the per-call grant again before replaying even a completed result', async (t) => {
  let revoked = false
  const f = fixture(t, { authorizeTool: (_, id) => !(id && revoked) })

  await f.connect()
  f.outcomes.push(
    () => terminal([call('first', 1)]),
    () => new Response(null, { status: 503 }),
  )
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.start))
  revoked = true
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.resume()!))
  assert.equal(f.requests.length, 2)
  assert.equal(f.calls.length, 1)
})

test('reconciles uncertain work once and revalidates previously unsent calls', async (t) => {
  const f = fixture(t)
  const cancelled = new AbortController()
  const first = f.options.tools[0]
  const reconciled: string[] = []
  const adapter = createGrokResponses({
    ...f.options,
    tools: [
      {
        ...first,
        async run(dispatch, signal) {
          const output = await first.run(dispatch, signal)

          if (dispatch.key.callId === 'first') cancelled.abort()

          return output
        },
      },
    ],
    async reconcile({ version, key, name }) {
      reconciled.push(key.callId)

      return { version, key, name, outcome: 'returned', output: 'json', value: 1 }
    },
  })

  await f.connect()
  f.outcomes.push(
    () => terminal([call('first', 1), call('second', 2)]),
    () => terminal([message('done')]),
  )
  await assert.rejects(
    f.host.turnWithToolExchange(f.id, { ...f.turn, signal: cancelled.signal }, adapter.start),
  )
  assert.deepEqual(
    f.calls.map(({ key }) => key.callId),
    ['first'],
  )
  await f.host.turnWithToolExchange(f.id, f.turn, adapter.resume()!)
  assert.deepEqual(reconciled, ['first'])
  assert.deepEqual(
    f.calls.map(({ key, phase }) => [key.callId, phase]),
    [
      ['first', 'ready'],
      ['second', 'resumed'],
    ],
  )
  assert.deepEqual(f.text, ['done'])
})

test('denies invalid batches and tools without a matching proof or per-call approval', async (t) => {
  for (const variant of [
    'duplicate ID',
    'invalid arguments',
    'missing consent',
    'stale proof',
  ] as const)
    await t.test(variant, async (t) => {
      const f = fixture(t)
      const adapter = createGrokResponses({
        ...f.options,
        approval: variant === 'missing consent' ? undefined : f.options.approval,
        profile(operation) {
          const input = f.options.profile(operation)

          if (!input || variant !== 'stale proof' || operation !== 'tools' || !input.observation)
            return input

          return {
            ...input,
            observation: {
              ...input.observation,
              proofs: input.observation.proofs?.map((proof) => ({ ...proof, expiresAt: now })),
            },
          }
        },
      })
      const outputs = [
        call('first', 1),
        variant === 'invalid arguments'
          ? { ...call('second', 2), arguments: '{"number":"wrong"}' }
          : call(variant === 'duplicate ID' ? 'first' : 'second', 2),
      ]

      await f.connect()
      f.outcomes.push(() => terminal(outputs))
      await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, adapter.start))
      assert.deepEqual(f.calls, [])
      assert.deepEqual(f.text, [])
      assert.equal(f.requests.length, variant === 'stale proof' ? 0 : 1)
    })
})

test('records terminal counters without forwarding failed output or inventing absent counts', async (t) => {
  const f = fixture(t)

  await f.connect()
  f.outcomes.push(() =>
    terminal([call('first', 1)], {
      status: 'incomplete',
      usage: { input_tokens: 0, output_tokens: -1, total_tokens: '25', cost_in_usd_ticks: 73 },
    }),
  )
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.start))
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.text, [])
  assert.equal(f.usage.length, 1)
  assert.deepEqual(f.usage[0], {
    id: (f.usage[0] as { id: string }).id,
    route: 'xai-responses',
    modelId: model,
    dispatchedAt: Date.parse(now),
    outcome: 'incomplete',
    inputTokens: 0,
    outputTokens: null,
    totalTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    reasoningTokens: null,
    costInUsdTicks: 73,
  })
})

test('Grok cut at its output limit keeps the text and says so; a cut tool call still fails', async (t) => {
  const f = fixture(t)
  const incomplete = (reason: string) => ({ status: 'incomplete', incomplete_details: { reason } })

  await f.connect()
  f.outcomes.push(
    () => terminal([{ ...message('Half'), status: 'incomplete' }], incomplete('max_output_tokens')),
    () => terminal([call('first', 1)], incomplete('max_output_tokens')),
    () => terminal([message('Half')], incomplete('content_filter')),
    () => terminal([message('Whole')]),
  )
  const next = () => f.host.turnWithToolExchange(f.id, f.turn, createGrokResponses(f.options).start)

  assert.equal((await next()).cut, true)
  assert.deepEqual(f.text, ['Half'])
  await assert.rejects(next())
  await assert.rejects(next())
  assert.deepEqual(f.calls, [])
  assert.equal((await next()).cut, false)
  assert.deepEqual(f.text, ['Half', 'Whole'])
})

test('Grok never emits reflections assembled across visible content items', async (t) => {
  const f = fixture(t)
  const first = credential.slice(0, -6)
  const last = credential.slice(-6)

  await f.connect()
  f.outcomes.push(() => terminal([message(first), message(last)]))
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, f.adapter.start))
  assert.equal(f.requests.length, 1)
  assert.equal(f.text.length, 0)
  assert.equal(f.calls.length, 0)
})

test('Grok rejects a reflected fixture credential in a function argument before approval', async (t) => {
  const f = fixture(t)
  const original = f.options.tools[0]
  let approved = 0
  const adapter = createGrokResponses({
    ...f.options,
    tools: [
      {
        ...original,
        definition: {
          ...original.definition,
          inputSchema: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
          },
        },
      },
    ],
    approval: (dispatch) => {
      approved++

      return f.options.approval?.(dispatch)
    },
  })

  await f.connect()
  f.outcomes.push(() =>
    terminal([{ ...call('first', 1), arguments: JSON.stringify({ value: credential }) }]),
  )
  await assert.rejects(f.host.turnWithToolExchange(f.id, f.turn, adapter.start))
  assert.equal(f.requests.length, 1)
  assert.equal(f.text.length, 0)
  assert.equal(approved, 0)
  assert.equal(f.calls.length, 0)
})
