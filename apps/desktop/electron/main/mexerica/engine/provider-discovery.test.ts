// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CONNECT_AI_PROVIDERS } from '../../../../src/mexerica/connect-ai/catalog.ts'
import { checkWithKey } from '../../local-runtime/custom-provider-probe.ts'

import { providerChecks } from './provider-checks.ts'

import type { TestContext } from 'node:test'

const apiKey = 'synthetic-discovery-key'
const inputFor = (id: string) => {
  const card = CONNECT_AI_PROVIDERS.find((provider) => provider.id === id)

  assert(card)

  return { baseUrl: card.baseUrl, protocol: card.protocol, apiKey }
}
const other = { baseUrl: 'https://fixture.invalid/v1', protocol: 'openai-chat', apiKey } as const

function stub(t: TestContext, reply: (url: URL, headers: Headers) => Response) {
  const requests: URL[] = []

  t.mock.method(globalThis, 'fetch', async (target: string, request: RequestInit) => {
    assert.equal(request.method ?? 'GET', 'GET')
    assert.equal(request.redirect, 'manual')
    assert.equal(request.body, undefined)
    request.signal?.throwIfAborted()
    const url = new URL(target)
    const headers = new Headers(request.headers)

    assert.equal(
      headers.get('authorization') ?? headers.get('x-api-key') ?? headers.get('x-goog-api-key'),
      headers.has('authorization') ? `Bearer ${apiKey}` : apiKey,
    )
    requests.push(url)

    return reply(url, headers)
  })

  return requests
}

test('xAI observes the four real lists, without treating ID-only rows as conversation', async (t) => {
  const input = inputFor('xai')
  let videoDenied = false
  const requests = stub(t, ({ pathname }) => {
    if (pathname === '/v1/models')
      return Response.json({
        data: [{ id: 'language-one', context_length: 500 }, { id: 'unknown' }],
      })
    if (pathname === '/v1/language-models')
      return Response.json({
        models: [
          { id: 'language-one', input_modalities: ['text', 'image'], output_modalities: ['text'] },
          { id: 'not-typed' },
        ],
      })
    if (pathname === '/v1/image-generation-models')
      return Response.json({ models: [{ id: 'image-one', input_modalities: ['text', 'image'] }] })
    assert.equal(pathname, '/v1/video-generation-models')

    return videoDenied
      ? new Response(null, { status: 403 })
      : Response.json({
          models: [
            {
              id: 'video-one',
              input_modalities: ['text', 'image', 'audio'],
              output_modalities: ['video', 'audio'],
            },
          ],
        })
  })
  const list = () => providerChecks('discover', input, t.signal)
  const full = await list()

  assert.deepEqual(full, {
    status: 'ok',
    completeness: 'complete',
    models: ['language-one', 'unknown', 'not-typed', 'image-one', 'video-one'],
    details: {
      'language-one': {
        inputs: ['text', 'image'],
        outputs: ['text'],
        operations: ['chat'],
        limits: { contextTokens: 500 },
      },
      'image-one': { inputs: ['text', 'image'], outputs: ['image'], operations: ['generate'] },
      'video-one': {
        inputs: ['text', 'image', 'audio'],
        outputs: ['video', 'audio'],
        operations: ['generate'],
      },
    },
    kinds: { 'image-one': 'image', 'video-one': 'video' },
  })
  assert.equal(requests.length, 4)
  assert(requests.every((url) => url.origin === new URL(input.baseUrl).origin))
  videoDenied = true
  const partial = await list()

  assert.equal(partial.completeness, 'partial')
  assert.deepEqual(partial.models, full.models?.slice(0, -1))
  assert.deepEqual(partial.kinds, { 'image-one': 'image' })
})

test('Google follows its token on the same URL, observes specialists and does not promote generateContent', async (t) => {
  const input = inputFor('google')
  const requests = stub(t, ({ pathname, searchParams }, headers) => {
    assert.equal(pathname, '/v1beta/models')
    assert.equal(headers.get('x-goog-api-key'), apiKey)

    return searchParams.get('pageToken') === 'safe+/='
      ? Response.json({
          models: [{ name: 'models/vector', supportedGenerationMethods: ['embedContent'] }],
        })
      : Response.json({
          nextPageToken: 'safe+/=',
          models: [
            {
              name: 'models/ref',
              supportedGenerationMethods: ['generateContent'],
              inputTokenLimit: 200,
            },
            { name: 'models/unknown', outputTokenLimit: 25 },
          ],
        })
  })

  assert.deepEqual(await providerChecks('discover', input, t.signal), {
    status: 'ok',
    completeness: 'complete',
    models: ['ref', 'unknown', 'vector'],
    details: {
      ref: { supportsGenerateContent: true, limits: { inputTokens: 200 } },
      unknown: { limits: { outputTokens: 25 } },
      vector: { supportsGenerateContent: false, operations: ['embed'] },
    },
  })
  assert.equal(requests.length, 2)
  assert.equal(requests[0].origin, requests[1].origin)
})

test('Anthropic follows after_id, preserves announced image and PDF and keeps last good page on failure', async (t) => {
  const input = inputFor('anthropic')
  let later = () => Response.json({ data: [{ id: 'second' }], has_more: false })
  const requests = stub(t, ({ searchParams }, headers) => {
    assert.equal(headers.get('anthropic-version'), '2023-06-01')

    return searchParams.get('after_id') === 'first'
      ? later()
      : Response.json({
          has_more: true,
          last_id: 'first',
          data: [
            {
              id: 'first',
              type: 'model',
              capabilities: { image_input: { supported: true }, pdf_input: { supported: true } },
              max_input_tokens: 400,
              max_tokens: 80,
            },
          ],
        })
  })
  const list = () => providerChecks('discover', input, t.signal)
  const first = { inputs: ['image', 'document'], limits: { inputTokens: 400, outputTokens: 80 } }

  assert.deepEqual(await list(), {
    status: 'ok',
    completeness: 'complete',
    models: ['first', 'second'],
    details: { first },
  })
  later = () => new Response(null, { status: 401 })
  assert.deepEqual(await list(), {
    status: 'ok',
    completeness: 'partial',
    models: ['first'],
    details: { first },
  })
  assert.equal(requests.length, 4)
})

test('discovery does not follow foreign links, repeats, spoofed or credential-bearing cursors', async (t) => {
  const google = inputFor('google')
  let token = 'repeat'
  const requests = stub(t, ({ pathname }) =>
    pathname === '/v1beta/models'
      ? Response.json({ models: [{ name: 'models/ref' }], nextPageToken: token })
      : Response.json({
          data: [
            {
              id: 'opaque',
              input_modalities: ['text'],
              architecture: { output_modalities: ['image'] },
            },
          ],
          next: 'https://fixture.invalid/elsewhere',
        }),
  )
  const catalog = { status: 'ok', completeness: 'partial', models: ['ref'] }

  assert.deepEqual(await providerChecks('discover', google, t.signal), catalog)
  assert.equal(requests.length, 2)
  for (token of [apiKey, 'https://fixture.invalid/pager'])
    assert.deepEqual(await providerChecks('discover', google, t.signal), catalog)
  assert.deepEqual(await providerChecks('discover', other, t.signal), {
    status: 'ok',
    completeness: 'partial',
    models: ['opaque'],
  })
  assert.equal(requests.length, 5)
})

test('OpenRouter annotations preserve mixed output but its public list does not prove account completeness', async (t) => {
  const requests = stub(t, () =>
    Response.json({
      data: [
        {
          id: 'mixed',
          architecture: {
            input_modalities: ['image', 'text'],
            output_modalities: ['audio', 'text'],
          },
        },
        { id: 'transcription', architecture: { output_modalities: ['transcription'] } },
      ],
    }),
  )

  assert.deepEqual(await providerChecks('discover', inputFor('openrouter'), t.signal), {
    status: 'ok',
    completeness: 'partial',
    models: ['mixed', 'transcription'],
    details: {
      mixed: { inputs: ['image', 'text'], outputs: ['audio', 'text'] },
      transcription: { outputs: ['text'], operations: ['transcribe'] },
    },
  })
  assert.equal(requests[0].searchParams.get('output_modalities'), 'all')
})

test('the 50-ID sample is not discovery; discovery caps IDs and pages, and propagates cancellation', async (t) => {
  let rows = 51
  const requests = stub(t, ({ pathname, searchParams }) => {
    if (pathname === '/v1beta/models') {
      const page = Number(searchParams.get('pageToken') ?? '0')

      return Response.json({
        models: [{ name: `models/ref-${page}` }],
        nextPageToken: String(page + 1),
      })
    }

    return Response.json({
      data: Array.from({ length: rows }, (_, id) => ({ id: `fixture-${id}` })),
    })
  })
  const sample = await checkWithKey(
    'opencode',
    { ...other, type: other.protocol, models: ['fixture-50'] },
    apiKey,
  )

  assert(sample.reached)
  assert.equal(sample.modelIds?.length, 50)
  assert.equal(sample.models?.answered, 1)
  assert.equal((await providerChecks('discover', other, t.signal)).models?.length, 51)
  rows = 1001
  const capped = await providerChecks('discover', other, t.signal)

  assert.equal(capped.models?.length, 1000)
  assert.equal(capped.completeness, 'partial')
  const cappedPages = await providerChecks('discover', inputFor('google'), t.signal)

  assert.equal(cappedPages.models?.length, 8)
  assert.equal(cappedPages.completeness, 'partial')
  assert.equal(requests.length, 11)
  assert.deepEqual(await providerChecks('discover', other, AbortSignal.abort()), {
    status: 'unreached',
    completeness: 'unknown',
  })
  assert.equal(requests.length, 11)
})
