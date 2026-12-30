import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  fetchModelCatalog,
  normalizeModel,
  parseModelCatalog,
} from '../../../shared/mexerica/model-catalog.ts'

import {
  indexCatalog,
  isNewModel,
  listedModels,
  publicModelDetails,
  retiredModel,
} from './match.ts'

import type { CatalogModel } from '../../../shared/mexerica/model-catalog.ts'

// The same fixture the server's tests answer with.
const fixture = JSON.parse(
  readFileSync(
    new URL('../../../shared/mexerica/model-catalog.fixture.json', import.meta.url),
    'utf8',
  ),
)
const model = (id: string, over: Partial<CatalogModel> = {}): CatalogModel => ({
  id,
  provider: id.split('/')[0] ?? '',
  name: id,
  isNew: false,
  retired: false,
  successors: [],
  ...over,
})
const index = indexCatalog([
  ...parseModelCatalog(fixture.response),
  model('x-ai/grok-4-3', { retired: true, successors: ['x-ai/grok-4-7'] }),
  model('x-ai/grok-4-7', { isNew: true }),
  model('deepseek/shared-name', { isNew: true }),
  model('qwen/shared-name', { isNew: true }),
])
const choice = (value: string, name = value, description?: string) => ({ value, name, description })

test('the app reads the catalog only where the server announces it', async () => {
  const paths: string[] = []
  const server = (features: unknown) => async (path: string) => {
    paths.push(path)

    return path === '/agent/bots/capabilities' ? features : fixture.response
  }

  assert.equal(await fetchModelCatalog('t', server({ teamDefaultModel: 2 })), null)
  assert.deepEqual(paths, ['/agent/bots/capabilities'])
  assert.equal(await fetchModelCatalog('t', () => Promise.reject(new Error('offline'))), null)
  const raw = await fetchModelCatalog('t', server(fixture.capabilities))

  assert.equal(paths.at(-1), '/teams/t/model-catalog')
  assert.deepEqual(
    parseModelCatalog(raw).map(({ id, isNew, retired }) => [id, isNew, retired]),
    [
      ['anthropic/claude-opus-4-1', false, true],
      ['anthropic/claude-opus-5-5', false, false],
      ['anthropic/claude-opus-5-6', true, false],
    ],
  )
})

test('an answer that does not read marks nothing', () => {
  for (const raw of [null, undefined, 'x', {}, { catalog: null }, { catalog: { models: 1 } }])
    assert.deepEqual(parseModelCatalog(raw), [])
  assert.deepEqual(parseModelCatalog({ catalog: { models: [null, { id: 1 }] } }), [])
})

test('names are normalized as the server does', () => {
  for (const [raw, normalized] of Object.entries(fixture.normalized))
    assert.equal(normalizeModel(raw), normalized)
})

test('the card uses public base model facts and declines ambiguous names, unversioned aliases and variants', () => {
  assert.equal(
    publicModelDetails(index, choice('anthropic/claude-opus-5.5'))?.prices?.direct?.input,
    4,
  )
  assert.equal(
    publicModelDetails(index, choice('openrouter/anthropic/claude-opus-5.5'))?.contextWindow,
    1_000_000,
  )
  for (const value of [
    'shared-name',
    'opus[1m]',
    'anthropic/claude-opus-5.5:free',
    'claude-opus-5.5[1m]',
    'claude-opus-5.5-20251221',
    'someone/anthropic/claude-opus-5.5',
  ])
    assert.equal(publicModelDetails(index, choice(value, 'Opus 5.5')), undefined, value)
  assert.equal(publicModelDetails(null, choice('anthropic/claude-opus-5.5')), undefined)
  assert.equal(publicModelDetails(index, choice('opus', 'Opus')), undefined)
  assert.equal(
    publicModelDetails(index, choice('opus', 'Opus', 'Opus 5.5 · Most capable'))?.id,
    'anthropic/claude-opus-5-5',
  )
})

test('public rates preserve zero and ignore invalid amounts and unconfirmed image capability', () => {
  const raw = model('openai/published')
  const [valid, malformed, variable] = parseModelCatalog({
    catalog: {
      models: [
        {
          ...raw,
          prices: {
            direct: { input: 0, output: 4, cacheRead: 0, cacheWrite: -1 },
            openRouter: { input: 1, output: 5, tiered: true },
          },
          contextWindow: 10,
          imageInput: false,
        },
        {
          ...raw,
          prices: { direct: { input: '-1', output: 0 }, openRouter: 'free' },
          contextWindow: 0,
          imageInput: 'true',
        },
        { ...raw, prices: null, contextWindow: null, variablePrice: true },
      ],
    },
  })

  assert.deepEqual(valid?.prices?.direct, { input: 0, output: 4, cacheRead: 0 })
  assert.deepEqual(valid?.prices?.openRouter, { input: 1, output: 5, tiered: true })
  assert.equal(valid?.contextWindow, 10)
  assert.equal(valid?.imageInput, false)
  assert.equal(malformed?.prices?.direct, undefined)
  assert.equal(malformed?.prices?.openRouter, undefined)
  assert.equal(malformed?.contextWindow, undefined)
  assert.equal(malformed?.imageInput, undefined)
  assert.equal(variable?.variablePrice, true)
  assert.equal(variable?.prices?.direct, undefined)
})

test('a new model is found by its id, through a gateway and by a Claude Code alias', () => {
  for (const found of [
    choice('claude-opus-5-6'),
    choice('claude-opus-5-6[1m]'),
    choice('anthropic/claude-opus-5-6'),
    choice('openrouter/anthropic/claude-opus-5.6'),
    choice('vercel-ai-gateway/xai/grok-4.7'),
    choice('opus', 'Opus', 'Opus 5.6 · Most capable'),
  ])
    assert.equal(isNewModel(index, found), true, found.value)
})

test('anything doubtful is neither new nor retired', () => {
  for (const unknown of [
    choice('shared-name'),
    choice('opus'),
    choice('mexerica-ai/claude-opus-5-6'),
    choice('my-gateway/anthropic/claude-opus-5-6'),
    choice('some/other/route/claude-opus-5-6'),
    choice('claude-opus-9'),
  ])
    assert.equal(isNewModel(index, unknown), false, unknown.value)
  assert.equal(isNewModel(null, choice('claude-opus-5-6')), false)
  assert.equal(retiredModel(null, choice('claude-opus-4-1'), []), undefined)
  // An alias moves by itself, and only OpenRouter's list says what OpenRouter stopped.
  assert.equal(retiredModel(index, choice('opus', 'Opus', 'Opus 4.1'), []), undefined)
  assert.equal(retiredModel(index, choice('grok-4.3'), []), undefined)
  assert.equal(retiredModel(index, choice('xai/grok-4.3'), []), undefined)
  assert.ok(retiredModel(index, choice('openrouter/x-ai/grok-4.3'), []))
})

test('the successor is the best one the same route offers, never one from elsewhere', () => {
  const retired = choice('claude-opus-4-1')
  const best = choice('claude-opus-5-6')
  const next = choice('claude-opus-5-5')

  assert.equal(retiredModel(index, retired, [retired, next, best])?.successor, best)
  assert.equal(retiredModel(index, retired, [retired, next])?.successor, next)
  assert.deepEqual(
    retiredModel(index, retired, [retired, choice('openrouter/anthropic/claude-opus-5.6')]),
    { id: 'anthropic/claude-opus-4-1' },
  )
})

test('the successor keeps the variant when there is one, and never adds one', () => {
  const long = choice('claude-opus-5-6[1m]')
  const plain = choice('claude-opus-5-6')

  assert.equal(retiredModel(index, choice('claude-opus-4-1[1m]'), [plain, long])?.successor, long)
  assert.equal(retiredModel(index, choice('claude-opus-4-1'), [long, plain])?.successor, plain)
  assert.equal(retiredModel(index, choice('claude-opus-4-1'), [long])?.successor, undefined)
})

test('a retired model leaves the list only with a successor there, and never the one in use', () => {
  const retired = choice('claude-opus-4-1')
  const next = choice('claude-opus-5-5')
  const other = choice('claude-haiku-9')

  assert.deepEqual(
    listedModels(index, [retired, next, other], () => false),
    [next, other],
  )
  assert.deepEqual(
    listedModels(index, [retired, other], () => false),
    [retired, other],
  )
  assert.deepEqual(
    listedModels(index, [retired, next], ({ value }) => value === retired.value),
    [retired, next],
  )
  assert.deepEqual(
    listedModels(null, [retired, next], () => false),
    [retired, next],
  )
})
