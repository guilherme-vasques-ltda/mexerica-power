import { expect, test } from 'bun:test'

import {
  MODELS_DEV_URL,
  OPENROUTER_URL,
  parseModelsDev,
  parseOpenRouter,
  readModelSources,
} from './sources'

const chat = { modalities: { input: ['text'], output: ['text'] } }
const modelsDev = {
  anthropic: {
    models: {
      'claude-opus-4-5-20251101': { name: 'Claude Opus 4.5 (dated)', ...chat },
      'claude-opus-4-5': {
        name: 'Claude Opus 4.5',
        release_date: '2025-11-24',
        status: 'deprecated',
        limit: { context: 200_000 },
        cost: { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
        ...chat,
      },
    },
  },
  openai: {
    models: {
      'gpt-6.2-sol': { name: 'GPT-6.2 Sol', ...chat },
      'text-embedding-3-small': { name: 'Embedding', ...chat },
      'gpt-image-2': { name: 'Image', modalities: { output: ['image'] } },
    },
  },
  google: { models: { 'gemini-4-neon': { name: 7, cost: 'free', limit: null, modalities: 1 } } },
  'some-reseller': { models: { 'claude-opus-4-5': { name: 'Resold' } } },
}
const openRouter = {
  data: [
    {
      id: 'anthropic/claude-opus-5.6:batch',
      name: 'Anthropic: Claude Opus 5.6 (batch)',
      pricing: { prompt: '0.000002', completion: '0.00001' },
    },
    {
      id: 'anthropic/claude-opus-5.6',
      name: 'Anthropic: Claude Opus 5.6',
      created: 1_797_877_359,
      context_length: 1_000_000,
      architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
      pricing: { prompt: '0.000004', completion: '0.00002', input_cache_read: '0.0000002' },
    },
    { id: 'nvidia/switchyard', name: 'NVIDIA: Switchyard', pricing: { prompt: '-1' } },
    { id: 'unknown-maker/model', name: 'Unknown' },
    { id: '~anthropic/claude-latest', name: 'Alias' },
    { id: 42 },
  ],
}
const answer = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
const noWait = () => Promise.resolve()

test('models.dev: chat models of three providers, one entry for a dated and an undated name', () => {
  const { models } = parseModelsDev(modelsDev)

  expect(models.map(({ id }) => id)).toEqual([
    'anthropic/claude-opus-4-5',
    'openai/gpt-6-2-sol',
    'google/gemini-4-neon',
  ])
  expect(models[0]).toEqual({
    id: 'anthropic/claude-opus-4-5',
    provider: 'anthropic',
    name: 'Claude Opus 4.5',
    contextWindow: 200_000,
    imageInput: false,
    price: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
    releasedAt: new Date('2025-11-24'),
    deprecated: true,
  })
  // Details that no longer read are left out; the model stays listed.
  expect(models[2]).toMatchObject({ name: 'gemini-4-neon', price: undefined })
})

test('OpenRouter: only the chosen makers, priced per million tokens, variants folded', () => {
  const { models } = parseOpenRouter(openRouter)

  expect(models.map(({ id }) => id)).toEqual(['nvidia/switchyard', 'anthropic/claude-opus-5-6'])
  expect(models[1]).toMatchObject({
    name: 'Claude Opus 5.6',
    contextWindow: 1_000_000,
    imageInput: true,
    price: { input: 4, output: 20, cacheRead: 0.2 },
  })
  expect(models[0]?.price).toBeUndefined()
  expect(models[0]?.variablePrice).toBe(true)
  expect(models[0]?.imageInput).toBeUndefined()
})

test('a price that rises with the prompt says so, and one that moves with the hour does not', () => {
  const pricing = { prompt: '0.000002', completion: '0.00001' }
  const priced = (id: string, over: object) => ({ id, pricing: { ...pricing, ...over } })
  const { models } = parseOpenRouter({
    data: [
      priced('openai/long', { overrides: [{ min_prompt_tokens: 272_000, prompt: '0.000004' }] }),
      priced('openai/hourly', { overrides: [null, { utc_days: ['sunday'], prompt: '0.000001' }] }),
      priced('openai/odd', { overrides: 'soon' }),
    ],
  })

  expect(Object.fromEntries(models.map(({ id, price }) => [id, price]))).toEqual({
    'openai/odd': { input: 2, output: 10 },
    'openai/long': { input: 2, output: 10, tiered: true },
    'openai/hourly': { input: 2, output: 10 },
  })
  const cost = { input: 2, output: 10, tiers: [{ input: 4, tier: { type: 'context' } }] }
  const direct = parseModelsDev({ ...modelsDev, openai: { models: { long: { cost } } } })

  expect(direct.models.find(({ id }) => id === 'openai/long')?.price?.tiered).toBe(true)
})

test('a model charged by the request never reads as free', () => {
  const pricing = { prompt: '0', completion: '0' }
  const { models } = parseOpenRouter({
    data: [
      { id: 'google/song', pricing: { ...pricing, request: '0.1' } },
      { id: 'google/free', pricing: { ...pricing, request: '0' } },
    ],
  })

  expect(models.map(({ price }) => price)).toEqual([undefined, { input: 0, output: 0 }])
})

test('other makers give their own prices without joining the list or failing the reading', () => {
  const cost = { input: 1.4, output: 4.4 }
  const { models, makerPrices } = parseModelsDev({
    ...modelsDev,
    zai: { models: { 'glm-5.3-20261101': { cost: { input: 9, output: 9 } }, 'glm-5.3': { cost } } },
    xai: 'changed',
  })

  expect(models).toHaveLength(3)
  expect([...(makerPrices ?? [])]).toEqual([['z-ai/glm-5-3', cost]])
})

test('an empty or unexpected answer is an error, never an empty catalog', () => {
  expect(() => parseModelsDev({})).toThrow()
  expect(() => parseModelsDev({ ...modelsDev, google: { models: {} } })).toThrow()
  expect(() => parseOpenRouter({ data: [] })).toThrow()
  expect(() => parseOpenRouter({ models: [] })).toThrow()
  expect(() => parseOpenRouter({ data: [{ slug: 'x' }] })).toThrow()
})

test('both lists are read without a key, and a passing failure is tried again', async () => {
  const calls: { url: string; init: RequestInit }[] = []
  let failures = 2
  const readings = await readModelSources((url, init) => {
    calls.push({ url, init })
    if (url === OPENROUTER_URL && failures-- > 0) return Promise.resolve(answer('busy', 503))

    return Promise.resolve(answer(url === MODELS_DEV_URL ? modelsDev : openRouter))
  }, noWait)

  expect(readings.map(({ source }) => source)).toEqual(['models.dev', 'openrouter'])
  expect(calls.filter(({ url }) => url === OPENROUTER_URL)).toHaveLength(3)
  for (const { init } of calls) {
    expect(init.method ?? 'GET').toBe('GET')
    expect(init.headers).toEqual({ accept: 'application/json' })
    expect(init.body).toBeUndefined()
  }
})

test('one list that keeps failing, times out or answers garbage fails the whole reading', async () => {
  const broken = [
    () => Promise.resolve(answer('no', 500)),
    () => Promise.reject(new DOMException('timed out', 'TimeoutError')),
    () => Promise.resolve(answer('<html>')),
    () => Promise.resolve(answer({ data: 'changed' })),
  ]

  for (const fail of broken)
    await expect(
      readModelSources(
        (url) => (url === OPENROUTER_URL ? fail() : Promise.resolve(answer(modelsDev))),
        noWait,
      ),
    ).rejects.toThrow()
})
