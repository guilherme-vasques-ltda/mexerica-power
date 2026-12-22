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

const used = {
  promptTokenCount: 50,
  cachedContentTokenCount: 20,
  candidatesTokenCount: 5,
  thoughtsTokenCount: 3,
  toolUsePromptTokenCount: 2,
  totalTokenCount: 60,
}

test('decodes visible Unicode, preserves opaque parts, and returns two named functions in one continuation', async (t) => {
  const { host, id: engineId } = setup(t)
  const output: string[] = []
  const ran: string[] = []
  const receipts: Parameters<NonNullable<GeminiNativeOptions['onUsage']>>[0][] = []
  const first = {
    functionCall: { name: 'one', id: 'remote-id', args: {} },
    thoughtSignature: '+/opaque==',
  }
  const second = { functionCall: { name: 'two', args: {} } }
  const thought = { thought: true, text: 'unshown', thoughtSignature: '☃ do not decode' }
  let posts = 0
  const native = createGeminiNativeTurn({
    model,
    access,
    tools: ['one', 'two'].map((name) =>
      tool(name, async ({ version, key }) => {
        ran.push(name)

        return {
          version,
          key,
          name,
          outcome: 'returned',
          output: 'text',
          value: `resultado ${name}`,
        }
      }),
    ),
    authorizeTool: () => true,
    onUsage: (receipt) => receipts.push(receipt),
    async transport(url, init) {
      assert.equal(
        String(url),
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
      )
      assert.equal(new Headers(init?.headers).get('x-goog-api-key'), credential)
      assert.equal(init?.redirect, 'error')
      const body = JSON.parse(String(init?.body))

      if (++posts === 1) {
        assert.deepEqual(body.systemInstruction, { parts: [{ text: 'system' }] })
        assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: 'prompt' }] }])
        assert.deepEqual(
          body.tools[0].functionDeclarations.map((d: { name: string }) => d.name),
          ['one', 'two'],
        )

        return stream(
          frame([{ text: 'Olá ' }, thought, first]),
          frame([second], true, { usageMetadata: used }),
        )
      }
      assert.deepEqual(output, [])
      assert.deepEqual(body.contents.slice(1), [
        { role: 'model', parts: [{ text: 'Olá ' }, thought, first, second] },
        {
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: 'one',
                id: 'remote-id',
                response: { output: 'resultado one' },
              },
            },
            { functionResponse: { name: 'two', response: { output: 'resultado two' } } },
          ],
        },
      ])

      return stream(frame([{ text: 'fim' }], true, { usageMetadata: { promptTokenCount: 7 } }))
    },
  })

  await host.connect(engineId, { ...config, model, baseUrl }, credential)
  await host.turnWithToolExchange(
    engineId,
    { conversation: 'chat', prompt: 'prompt', systemPrompt: 'system', text: (s) => output.push(s) },
    native.adapter,
  )
  assert.equal(native.hasDispatched(), true)
  assert.deepEqual(ran, ['one', 'two'])
  assert.deepEqual(output, ['Olá ', 'fim'])
  assert.equal(posts, 2)
  assert.equal(new Set(receipts.map(({ id }) => id)).size, 2)
  assert.deepEqual(
    receipts.map(({ id: _callId, dispatchedAt, ...receipt }) => {
      assert.ok(dispatchedAt > 0)

      return receipt
    }),
    [
      {
        route: 'google-generate-content',
        modelId: model,
        outcome: 'completed',
        inputTokens: 50,
        cacheReadTokens: 20,
        newInputTokens: 30,
        outputTokens: 5,
        reasoningTokens: 3,
        toolInputTokens: 2,
        totalTokens: 60,
      },
      { route: 'google-generate-content', modelId: model, outcome: 'completed', inputTokens: 7 },
    ],
  )
})

test('a refused approval is a refusal, never success; invalid output and interrupted POST are not retried', async (t) => {
  const { host, id } = setup(t)
  const request = {
    conversation: 'chat',
    prompt: 'prompt',
    text: (part: string) => assert.equal(part, 'no action'),
  }

  await host.connect(id, { ...config, model, baseUrl }, credential)
  for (const mode of ['refused', 'invalid', 'interrupted'] as const) {
    let posts = 0
    const receipts: string[] = []
    const native = createGeminiNativeTurn({
      model,
      access,
      tools: [
        tool(
          'one',
          async (call) => {
            if (mode === 'refused') assert.fail('approval refused')

            return { ...call, outcome: 'returned', output: 'text', value: { invalid: true } }
          },
          true,
        ),
      ],
      authorizeTool: () => true,
      approval: ({ version, key, name }) => ({
        version,
        key,
        name,
        decision: mode === 'refused' ? 'refused' : 'granted',
      }),
      onUsage: ({ outcome }) => receipts.push(outcome),
      async transport(_url, init) {
        if (++posts === 1) {
          if (mode === 'interrupted') throw new Error('untrusted failure')

          return stream(
            frame([{ functionCall: { name: 'one', args: {} }, thoughtSignature: 'opaque' }], true),
          )
        }
        assert.equal(mode, 'refused')
        const body = JSON.parse(String(init?.body))

        assert.deepEqual(body.contents.at(-1).parts, [
          { functionResponse: { name: 'one', response: { error: 'refused' } } },
        ])

        return stream(frame([{ text: 'no action' }], true))
      },
    })
    const run = () => host.turnWithToolExchange(id, request, native.adapter)

    if (mode === 'refused') await run()
    else await assert.rejects(run(), /Gemini/)
    await assert.rejects(run(), /Gemini/)
    assert.equal(native.hasDispatched(), true)
    assert.equal(posts, mode === 'refused' ? 2 : 1)
    assert.deepEqual(
      receipts,
      mode === 'refused'
        ? ['completed', 'completed']
        : [mode === 'invalid' ? 'completed' : 'failed'],
    )
  }
})

test('eligibility and billing evidence are checked before keys; cancelling a live stream reports once and never resumes', async (t) => {
  const { host, id } = setup(t)
  const request = {
    conversation: 'chat',
    prompt: 'private prompt',
    text: () => assert.fail('no text'),
  }

  await host.connect(id, { ...config, model, baseUrl }, credential)
  const unavailable = createGeminiNativeTurn({
    model,
    access: (identity) => ({ ...access(identity), billing: { state: 'unknown' } }),
    tools: [],
    authorizeTool: () => true,
    transport: () => assert.fail('billing was not confirmed'),
  })

  await assert.rejects(host.turnWithToolExchange(id, request, unavailable.adapter))
  assert.equal(unavailable.hasDispatched(), false)

  const controller = new AbortController()
  const receipts: string[] = []
  let cancelled = false
  const cancellation = createGeminiNativeTurn({
    model,
    access,
    tools: [],
    authorizeTool: () => true,
    onUsage: ({ outcome }) => receipts.push(outcome),
    async transport() {
      return new Response(
        new ReadableStream({
          pull() {
            controller.abort()
          },
          cancel() {
            cancelled = true
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    },
  })

  await assert.rejects(
    host.turnWithToolExchange(id, { ...request, signal: controller.signal }, cancellation.adapter),
  )
  assert.equal(cancellation.hasDispatched(), true)
  assert.equal(cancelled, true)
  assert.deepEqual(receipts, ['cancelled'])
})

test('approved inline video is sent once and an oversized request never posts', async (t) => {
  const { host, id } = setup(t)
  const bodies: string[] = []
  const create = () =>
    createGeminiNativeTurn({
      model,
      access,
      tools: [],
      authorizeTool: () => false,
      async transport(_url, init) {
        bodies.push(String(init?.body))

        return stream(frame([{ text: 'Sample reply.' }], true))
      },
    })
  const visible: string[] = []
  const request = {
    conversation: 'fixture-video',
    prompt: 'What happens?',
    text: (part: string) => visible.push(part),
  }
  const inlineData = { mimeType: 'video/webm', data: 'c3ludGhldGlj' }
  const approved = create()
  const callback = t.mock.fn(() => ({ parts: [{ inlineData }], check: () => undefined }))

  await host.connect(id, { ...config, model, baseUrl }, credential)
  await host.turnWithToolExchange(id, { ...request, selectedVideo: callback }, approved.adapter)
  assert.equal(callback.mock.callCount(), 1)
  assert.equal(bodies.length, 1)
  assert.deepEqual(JSON.parse(bodies[0]).contents[0].parts, [
    { inlineData },
    { text: request.prompt },
  ])
  assert.deepEqual(visible, ['Sample reply.'])
  const oversized = create()

  await assert.rejects(
    host.turnWithToolExchange(
      id,
      {
        ...request,
        selectedVideo: () => ({
          parts: [{ inlineData: { ...inlineData, data: 'A'.repeat(20_000_000) } }],
          check: () => undefined,
        }),
      },
      oversized.adapter,
    ),
  )
  assert.equal(oversized.hasDispatched(), false)
  assert.equal(bodies.length, 1)
})
