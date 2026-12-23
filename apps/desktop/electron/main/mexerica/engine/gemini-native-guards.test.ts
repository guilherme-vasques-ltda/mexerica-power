import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  access,
  baseUrl,
  credential,
  frame,
  model,
  stream,
  tool,
} from './gemini-native-fixtures.ts'
import { createGeminiNativeTurn } from './gemini-native.ts'
import { config, setup } from './test-host.ts'

import type { GeminiNativeOptions } from './gemini-native.ts'

const request = {
  conversation: 'chat',
  prompt: 'fixture',
  text: () => assert.fail('unexpected text'),
}
const call = { functionCall: { name: 'one', args: {} }, thoughtSignature: 'opaque+/=' }
const tools = [tool('one', async () => assert.fail('unexpected local tool'))]

test('chat access does not imply tool access, and a billing or identity mismatch cannot dispatch', async (t) => {
  const { host, id } = setup(t)
  const denied: GeminiNativeOptions['access'][] = [
    (identity) => {
      const current = access(identity)

      return identity.operation === 'chat'
        ? { ...current, observation: { ...current.observation, proofs: [] } }
        : current
    },
    (identity) => {
      const current = access(identity)

      return identity.operation === 'chat'
        ? current
        : { ...current, observation: { ...current.observation, proofs: [] } }
    },
    (identity) => ({ ...access(identity), billing: { state: 'active', project: 'other-project' } }),
    (identity) => ({
      ...access(identity),
      eligible: { ...access(identity).eligible, professional: false },
    }),
    (identity) => {
      const current = access(identity)

      return {
        ...current,
        observation: {
          ...current.observation,
          access: { ...current.observation.access, type: 'subscription' },
        },
      }
    },
  ]

  await host.connect(id, { ...config, model, baseUrl }, credential)
  for (const authorize of denied) {
    const native = createGeminiNativeTurn({
      model,
      access: authorize,
      tools,
      authorizeTool: () => true,
      transport: () => assert.fail('denied before POST'),
    })

    await assert.rejects(host.turnWithToolExchange(id, request, native.adapter))
    assert.equal(native.hasDispatched(), false)
  }
})

test('an incompatible connection is rejected before POST', async (t) => {
  const { host, id } = setup(t)

  await host.connect(id, { ...config, model }, credential)
  const native = createGeminiNativeTurn({
    model,
    access,
    tools: [],
    authorizeTool: () => true,
    transport: () => assert.fail('Google credentials must never go to a compatible proxy'),
  })

  await assert.rejects(host.turnWithToolExchange(id, request, native.adapter), /Gemini/)
  assert.equal(native.hasDispatched(), false)
})

test('incomplete, mismatched or unsigned model output does not run a local tool or continue', async (t) => {
  const { host, id } = setup(t)
  const responses = [
    { data: frame([call]), outcome: 'incomplete', returned: model },
    {
      data: frame([call], true, { modelVersion: 'gemini-4-carbon' }),
      outcome: 'failed',
      returned: 'gemini-4-carbon',
    },
    {
      data: frame([{ functionCall: call.functionCall }], true),
      outcome: 'completed',
      returned: model,
    },
    {
      data: frame(
        [
          { ...call, functionCall: { ...call.functionCall, id: 'duplicate' } },
          { functionCall: { ...call.functionCall, id: 'duplicate' } },
        ],
        true,
      ),
      outcome: 'completed',
      returned: model,
    },
  ]

  await host.connect(id, { ...config, model, baseUrl }, credential)
  for (const { data, outcome, returned } of responses) {
    let posts = 0
    const receipts: Parameters<NonNullable<GeminiNativeOptions['onUsage']>>[0][] = []
    const native = createGeminiNativeTurn({
      model,
      access,
      tools,
      authorizeTool: () => true,
      onUsage: (receipt) => receipts.push(receipt),
      async transport() {
        assert.equal(++posts, 1)

        return stream(data)
      },
    })

    await assert.rejects(host.turnWithToolExchange(id, request, native.adapter), /Gemini/)
    assert.equal(posts, 1)
    assert.equal(native.hasDispatched(), true)
    assert.deepEqual(
      receipts.map(({ modelId, outcome: result }) => [modelId, result]),
      [[returned, outcome]],
    )
  }
})

test('revocation after the first POST invalidates pending local calls and provider continuation', async (t) => {
  const { host, id } = setup(t)
  let revoked = false
  let posts = 0
  const native = createGeminiNativeTurn({
    model,
    access: (identity) => (revoked ? null : access(identity)),
    tools,
    authorizeTool: () => true,
    onUsage: () => {
      revoked = true
    },
    async transport() {
      assert.equal(++posts, 1)

      return stream(frame([call], true))
    },
  })

  await host.connect(id, { ...config, model, baseUrl }, credential)
  await assert.rejects(host.turnWithToolExchange(id, request, native.adapter), /Gemini/)
  assert.equal(posts, 1)
  assert.equal(native.hasDispatched(), true)
})

test('a second function round carries both original signatures and each result only once', async (t) => {
  const { host, id } = setup(t)
  const ran: string[] = []
  const calls = [
    { functionCall: { name: 'one', args: {} }, thoughtSignature: 'first+/=' },
    { functionCall: { name: 'two', args: {} }, thoughtSignature: 'second+/=' },
  ]
  const replies = calls.map(({ functionCall: { name } }) => ({
    functionResponse: { name, response: { output: name } },
  }))
  let index = 0
  const native = createGeminiNativeTurn({
    model,
    access,
    tools: calls.map(({ functionCall: { name } }) =>
      tool(name, async ({ version, key }) => {
        ran.push(name)

        return { version, key, name, outcome: 'returned', output: 'text', value: name }
      }),
    ),
    authorizeTool: () => true,
    async transport(_url, init) {
      const { contents } = JSON.parse(String(init?.body))
      const prior = calls.slice(0, index).flatMap((part, at) => [
        { role: 'model', parts: [part] },
        { role: 'user', parts: [replies[at]] },
      ])

      assert.deepEqual(contents.slice(1), prior)
      const next = calls[index++]

      return stream(frame(next ? [next] : [{ text: 'done' }], true))
    },
  })

  await host.connect(id, { ...config, model, baseUrl }, credential)
  await host.turnWithToolExchange(
    id,
    {
      ...request,
      text: (text) => assert.equal(text, 'done'),
    },
    native.adapter,
  )
  assert.equal(index, 3)
  assert.deepEqual(ran, ['one', 'two'])
})

test('Gemini rejects reflected fixture credentials before visible text or tool approval', async (t) => {
  const cases = ['whole text', 'split SSE', 'tool arguments', 'split continuation'] as const

  for (const variant of cases)
    await t.test(variant, async (subtest) => {
      const { host, id } = setup(subtest)
      const text: string[] = []
      const split = Math.floor(credential.length / 2)
      const first = credential.slice(0, split)
      const last = credential.slice(split)
      let posts = 0
      let approvals = 0
      let runs = 0
      const action = tool(
        'one',
        async ({ version, key, name }) => {
          runs++

          return {
            version,
            key,
            name,
            outcome: 'returned',
            output: 'text',
            value: 'fixture result',
          }
        },
        true,
      )
      const native = createGeminiNativeTurn({
        model,
        access,
        tools: [
          {
            ...action,
            definition: {
              ...action.definition,
              inputSchema: {
                type: 'object',
                properties: { value: { type: 'string' } },
                additionalProperties: false,
              },
            },
          },
        ],
        authorizeTool: () => true,
        approval: ({ version, key, name }) => {
          approvals++

          return { version, key, name, decision: 'granted' }
        },
        async transport() {
          posts++
          if (variant === 'whole text') return stream(frame([{ text: credential }, call], true))
          if (variant === 'split SSE')
            return stream(frame([{ text: first }]), frame([{ text: last }, call], true))
          if (variant === 'tool arguments')
            return stream(
              frame(
                [{ ...call, functionCall: { ...call.functionCall, args: { value: credential } } }],
                true,
              ),
            )

          return posts === 1
            ? stream(frame([{ text: first }, call], true))
            : stream(frame([{ text: last }], true))
        },
      })

      await host.connect(id, { ...config, model, baseUrl }, credential)
      await assert.rejects(
        host.turnWithToolExchange(
          id,
          { ...request, text: (part) => text.push(part) },
          native.adapter,
        ),
        /Gemini/,
      )
      const continued = variant === 'split continuation'

      assert.equal(text.length, 0)
      assert.equal(approvals, continued ? 1 : 0)
      assert.equal(runs, continued ? 1 : 0)
      assert.equal(posts, continued ? 2 : 1)
    })
})

test('Gemini does not place the fixture credential from a tool result in a continuation body', async (t) => {
  const { host, id } = setup(t)
  let posts = 0
  let ran = false
  const native = createGeminiNativeTurn({
    model,
    access,
    tools: [
      tool('one', async ({ version, key, name }) => {
        ran = true

        return { version, key, name, outcome: 'returned', output: 'text', value: credential }
      }),
    ],
    authorizeTool: () => true,
    async transport() {
      posts++

      return stream(frame([call], true))
    },
  })

  await host.connect(id, { ...config, model, baseUrl }, credential)
  await assert.rejects(host.turnWithToolExchange(id, request, native.adapter), /Gemini/)
  assert.equal(ran, true)
  assert.equal(posts, 1)
})

test('Gemini cut at its output limit keeps the text and says so; a cut tool call still fails', async (t) => {
  const { host, id } = setup(t)

  await host.connect(id, { ...config, model, baseUrl }, credential)
  const run = (parts: unknown[], finishReason: string) => {
    const text: string[] = []
    const native = createGeminiNativeTurn({
      model,
      access,
      tools,
      authorizeTool: () => true,
      transport: async () =>
        stream({
          candidates: [{ index: 0, content: { role: 'model', parts }, finishReason }],
          modelVersion: model,
        }),
    })
    const turn = { ...request, text: (part: string) => text.push(part) }

    return { text, ended: host.turnWithToolExchange(id, turn, native.adapter) }
  }
  const cut = run([{ text: 'Half' }], 'MAX_TOKENS')

  assert.equal((await cut.ended).cut, true)
  assert.deepEqual(cut.text, ['Half'])
  assert.equal((await run([{ text: 'Whole' }], 'STOP').ended).cut, false)
  await assert.rejects(run([call], 'MAX_TOKENS').ended, /Gemini/)
  await assert.rejects(run([{ text: 'Half' }], 'SAFETY').ended, /Gemini/)
})
