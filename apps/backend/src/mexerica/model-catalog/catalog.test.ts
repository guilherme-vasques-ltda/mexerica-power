import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import {
  catalogView,
  lineOf,
  NEW_MODEL_MS,
  normalizeModel,
  OUTAGE_HOLD,
  planReading,
  successorsOf,
} from './catalog'

import type { CatalogState, ModelFacts } from './catalog'

// What the Desktop reads: both sides are tested against it.
const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dir, '../../../../desktop/shared/mexerica/model-catalog.fixture.json'),
    'utf8',
  ),
)

const DAY = 24 * 60 * 60 * 1000
const start = new Date('2026-12-01T12:00:00Z')
const day = (count: number) => new Date(start.getTime() + count * DAY)
const facts = (id: string, over: Partial<ModelFacts> = {}): ModelFacts => ({
  id,
  provider: id.split('/')[0] ?? '',
  name: id,
  ...over,
})
const reading = (...ids: string[]) => [{ source: 'models.dev', models: ids.map((id) => facts(id)) }]

function readDaily(days: string[][]) {
  let state: CatalogState | null = null

  days.forEach((ids, at) => {
    state = planReading(state, reading(...ids), day(at))
  })

  return state as unknown as CatalogState
}

const item = (state: CatalogState, id: string, now = state.readAt) =>
  catalogView(state, now).models.find((model) => model.id === id)

const OPUS = 'anthropic/claude-opus-5'
const SONNET = 'anthropic/claude-sonnet-5'

describe('new models', () => {
  test('the first reading marks nothing as new', () => {
    const state = planReading(null, reading(OPUS, SONNET), start)

    expect(state.version).toBe(1)
    expect(catalogView(state, start).models.map(({ isNew }) => isNew)).toEqual([false, false])
  })

  test('a model seen later is new for 14 days, and only from its first sight', () => {
    const state = readDaily([[SONNET], [SONNET, OPUS]])
    const seen = day(1).getTime()

    expect(item(state, OPUS)?.isNew).toBe(true)
    expect(item(state, OPUS, new Date(seen + NEW_MODEL_MS - 1))?.isNew).toBe(true)
    expect(item(state, OPUS, new Date(seen + NEW_MODEL_MS))?.isNew).toBe(false)
    expect(item(state, SONNET)?.isNew).toBe(false)
  })

  test('a list read for the first time is a baseline of its own', () => {
    const first = planReading(null, reading(OPUS), start)
    const second = planReading(
      first,
      [...reading(OPUS), { source: 'openrouter', models: [facts('x-ai/grok-4-7'), facts(SONNET)] }],
      day(1),
    )

    expect(catalogView(second, day(1)).models.some(({ isNew }) => isNew)).toBe(false)
    const third = planReading(
      second,
      [
        ...reading(OPUS),
        {
          source: 'openrouter',
          models: [facts('x-ai/grok-4-7'), facts(SONNET), facts('x-ai/grok-5')],
        },
      ],
      day(2),
    )

    expect(item(third, 'x-ai/grok-5')?.isNew).toBe(true)
  })
})

describe('retired models', () => {
  test('one or two readings without it change nothing, the third retires it', () => {
    const present = [SONNET, OPUS]

    for (const missing of [1, 2]) {
      const state = readDaily([present, ...Array.from({ length: missing }, () => [SONNET])])

      expect(item(state, OPUS)?.retired).toBe(false)
    }
    const state = readDaily([present, [SONNET], [SONNET], [SONNET]])

    expect(item(state, OPUS)?.retired).toBe(true)
    expect(state.models.find(({ id }) => id === OPUS)?.retiredAt).toEqual(day(3))
    expect(item(state, SONNET)?.retired).toBe(false)
  })

  test('coming back starts the count again, and brings a retired one back without a new mark', () => {
    const both = [SONNET, OPUS]
    const back = readDaily([both, [SONNET], [SONNET], both, [SONNET], [SONNET]])

    expect(item(back, OPUS)?.retired).toBe(false)
    const returned = readDaily([both, [SONNET], [SONNET], [SONNET], both])

    expect(item(returned, OPUS)).toMatchObject({ retired: false, isNew: false })
  })

  test('a model still in the other catalog is not missing', () => {
    let state = planReading(
      null,
      [...reading(OPUS, SONNET), { source: 'openrouter', models: [facts(OPUS)] }],
      start,
    )

    for (const at of [1, 2, 3, 4])
      state = planReading(
        state,
        [...reading(SONNET), { source: 'openrouter', models: [facts(OPUS)] }],
        day(at),
      )
    expect(item(state, OPUS)?.retired).toBe(false)
  })

  test('three of one provider missing together wait 14 readings; another provider does not', () => {
    const gone = ['a', 'b', 'c'].map((name) => `anthropic/${name}`)
    const after = (readings: number) =>
      readDaily([
        [SONNET, ...gone, 'google/gemini-4', 'google/gemini-3'],
        ...Array.from({ length: readings }, () => [SONNET, 'google/gemini-4']),
      ])
    const retired = (state: CatalogState) =>
      catalogView(state, state.readAt)
        .models.filter((model) => model.retired)
        .map(({ id }) => id)

    expect(retired(after(3))).toEqual(['google/gemini-3'])
    expect(retired(after(OUTAGE_HOLD - 1))).toEqual(['google/gemini-3'])
    expect(retired(after(OUTAGE_HOLD))).toEqual([...gone, 'google/gemini-3'])
  })

  test('a provider with nothing listed counts no misses', () => {
    const state = readDaily([
      [OPUS, 'google/gemini-4'],
      ...Array.from({ length: 20 }, () => ['google/gemini-4']),
    ])

    expect(state.models.find(({ id }) => id === OPUS)).toMatchObject({ missing: 0 })
    expect(item(state, OPUS)?.retired).toBe(false)
  })
})

describe('successors', () => {
  const model = (id: string, released: string, input: number, over: Partial<ModelFacts> = {}) =>
    facts(id, { releasedAt: new Date(released), price: { input, output: input * 5 }, ...over })
  const state = planReading(
    null,
    [
      {
        source: 'models.dev',
        models: [
          model('anthropic/claude-opus-4-1', '2025-08-05', 15),
          model('anthropic/claude-opus-5', '2026-07-24', 5),
          model('anthropic/claude-opus-5-6', '2026-12-21', 4),
          model('anthropic/claude-sonnet-5-6', '2026-12-21', 2),
          model('anthropic/claude-haiku-4-5', '2025-10-15', 1),
          model('anthropic/claude-fable-5-2', '2026-11-09', 40),
          model('openai/gpt-5-5', '2026-04-23', 5),
          model('openai/gpt-6-1-sol', '2026-09-29', 2),
          model('openai/gpt-6-2-sol', '2026-11-17', 2),
          model('openai/gpt-6-2-sol-healthcare', '2026-11-24', 2),
          model('openai/gpt-7', '2026-12-01', 5),
          model('openai/gpt-5-3-codex', '2026-02-05', 1.75),
          model('google/gemini-3-pro', '2026-02-19', 2, { deprecated: true }),
          model('google/gemini-3-flash', '2025-12-17', 1),
        ],
      },
    ],
    start,
  )
  const of = (id: string) => {
    const found = state.models.find((entry) => entry.id === id)

    if (!found) throw new Error(id)

    return successorsOf(found, state.models)
  }

  test('the newest of the line comes first, then the rest of the provider within twice the price', () => {
    expect(of('anthropic/claude-opus-4-1')).toEqual([
      'anthropic/claude-opus-5-6',
      'anthropic/claude-opus-5',
      'anthropic/claude-sonnet-5-6',
      'anthropic/claude-haiku-4-5',
    ])
    expect(of('anthropic/claude-haiku-4-5')).toEqual(['anthropic/claude-sonnet-5-6'])
  })

  test('a renamed line comes before the same line', () => {
    expect(of('openai/gpt-5-5').slice(0, 3)).toEqual([
      'openai/gpt-6-2-sol',
      'openai/gpt-6-1-sol',
      'openai/gpt-7',
    ])
  })

  test('never a specialized, deprecated, older, missing or retired model', () => {
    expect(of('openai/gpt-5-3-codex')).not.toContain('openai/gpt-6-2-sol-healthcare')
    expect(of('google/gemini-3-flash')).toEqual([])
    expect(of('anthropic/claude-opus-5-6')).toEqual(['anthropic/claude-sonnet-5-6'])
    const next = planReading(
      state,
      [
        {
          source: 'models.dev',
          models: state.models.filter(({ id }) => id !== 'anthropic/claude-opus-5-6'),
        },
      ],
      day(1),
    )
    const old = next.models.find(({ id }) => id === 'anthropic/claude-opus-4-1')

    expect(old && successorsOf(old, next.models)[0]).toBe('anthropic/claude-opus-5')
  })

  test('a line is the name without its versions', () => {
    expect(
      [
        'anthropic/claude-3-5-sonnet',
        'openai/gpt-4o-mini',
        'openai/o3',
        'moonshotai/kimi-k3-1-pro',
        'google/gemini-3-1-pro-preview',
      ].map(lineOf),
    ).toEqual([
      'anthropic/claude-sonnet',
      'openai/gpt-mini',
      'openai/o',
      'moonshotai/kimi-pro',
      'google/gemini-pro',
    ])
  })
})

describe('the contract with the Desktop', () => {
  test('names are normalized alike', () => {
    for (const [raw, normalized] of Object.entries(fixture.normalized))
      expect(normalizeModel(raw)).toBe(normalized as string)
  })

  test('only confirmed image input and known prices become public facts', () => {
    const state = planReading(
      null,
      [
        {
          source: 'models.dev',
          models: [
            facts(OPUS, { imageInput: true, price: { input: 0, output: 2 } }),
            facts(SONNET, { imageInput: true }),
          ],
        },
        {
          source: 'openrouter',
          models: [
            facts(OPUS, { variablePrice: true }),
            facts(SONNET, { imageInput: false, variablePrice: true }),
          ],
        },
      ],
      start,
    )

    expect(item(state, OPUS)).toMatchObject({ imageInput: true, price: null, variablePrice: true })
    expect(item(state, SONNET)).toMatchObject({ price: null, variablePrice: true })
    expect(item(state, SONNET)).not.toHaveProperty('imageInput')
  })

  test('each route keeps its own price, and one alone never stands in for the other', () => {
    const state = planReading(
      null,
      [
        {
          source: 'models.dev',
          models: [facts(OPUS, { price: { input: 5, output: 25 } }), facts(SONNET)],
          makerPrices: new Map([
            ['x-ai/grok-4-7', { input: 3, output: 15 }],
            ['x-ai/never-listed', { input: 1, output: 1 }],
          ]),
        },
        {
          source: 'openrouter',
          models: [
            facts(OPUS, { price: { input: 5.5, output: 27.5, tiered: true } }),
            facts(SONNET, { price: { input: 3, output: 15 } }),
            facts('x-ai/grok-4-7', { price: { input: 2, output: 10 } }),
          ],
        },
      ],
      start,
    )

    expect(item(state, OPUS)).toMatchObject({
      price: { input: 5, output: 25 },
      prices: {
        direct: { input: 5, output: 25 },
        openRouter: { input: 5.5, output: 27.5, tiered: true },
      },
    })
    expect(item(state, SONNET)?.prices).toEqual({ openRouter: { input: 3, output: 15 } })
    expect(item(state, 'x-ai/grok-4-7')?.prices).toEqual({
      direct: { input: 3, output: 15 },
      openRouter: { input: 2, output: 10 },
    })
    // A price alone lists no model.
    expect(item(state, 'x-ai/never-listed')).toBeUndefined()
  })

  test('the view has the shape the Desktop reads', () => {
    const { models, version, readAt } = fixture.response.catalog
    const now = new Date(readAt)
    const state: CatalogState = {
      version,
      readAt: now,
      lists: [],
      models: [
        {
          ...facts('anthropic/claude-opus-4-1', { name: 'Claude Opus 4.1' }),
          contextWindow: 200_000,
          price: { input: 15, output: 75 },
          firstSeenAt: start,
          lastSeenAt: start,
          baseline: true,
          missing: 3,
          retiredAt: now,
        },
        {
          ...facts('anthropic/claude-opus-5-5', { name: 'Claude Opus 5.5' }),
          contextWindow: 1_000_000,
          price: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
          prices: {
            direct: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
            openRouter: { input: 4.4, output: 22, tiered: true },
          },
          firstSeenAt: start,
          lastSeenAt: now,
          baseline: true,
          missing: 0,
        },
        {
          ...facts('anthropic/claude-opus-5-6', { name: 'Claude Opus 5.6' }),
          firstSeenAt: now,
          lastSeenAt: now,
          baseline: false,
          missing: 0,
        },
      ],
    }

    expect(catalogView(state, now)).toEqual({ version, readAt, models })
  })
})
