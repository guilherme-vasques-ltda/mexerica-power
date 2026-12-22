import { describe, expect, test } from 'bun:test'

import {
  catalogSessionConfig,
  offeredSessionConfig,
} from '@/lib/claude-code-preview/session-config-catalog'
import { parseSessionConfigOptions } from '@/lib/claude-code-preview/session-config-options'

import { flattenConfigChoices, matchNearestEffort } from './acp-config-normalize'

const choice = (value: string) => ({ value, name: value.toUpperCase() })
const grouped = [
  { group: 'first', name: 'First', options: [choice('a'), choice('b')] },
  { group: 'second', name: 'Second', options: [choice('c')] },
]

describe('grouped choices', () => {
  test('groups are read as one list, a flat list stays as it is', () => {
    expect(flattenConfigChoices(grouped)).toEqual([choice('a'), choice('b'), choice('c')])
    expect(flattenConfigChoices([choice('a'), null, 'x'])).toEqual([choice('a'), null, 'x'])
  })

  test('groups nested past the limit are not followed', () => {
    let nested: unknown = choice('deep')

    for (let i = 0; i < 6; i += 1) nested = { options: [nested] }
    expect(flattenConfigChoices([nested])).not.toContainEqual(choice('deep'))
  })

  test('the session’s settings keep every grouped choice and drop what is not one', () => {
    const [model] = parseSessionConfigOptions([
      {
        id: 'model',
        name: 'Model',
        currentValue: 'a',
        options: [...grouped, { value: ['route', 'x'], name: 'Structured' }],
      },
    ])

    expect(model?.options.map((option) => option.value)).toEqual(['a', 'b', 'c'])
  })
})

describe('the closest effort', () => {
  test('the same level wins, whatever its case', () => {
    expect(matchNearestEffort('High', ['low', 'high'])).toBe('high')
  })

  test('the closest one, the higher of two equally close', () => {
    expect(matchNearestEffort('xhigh', ['low', 'medium', 'high', 'max'])).toBe('max')
    expect(matchNearestEffort('max', ['low', 'medium', 'high'])).toBe('high')
    expect(matchNearestEffort('minimal', ['low', 'medium'])).toBe('low')
  })

  test('nothing for a level outside the scale', () => {
    expect(matchNearestEffort('gone', ['low'])).toBeUndefined()
    expect(matchNearestEffort('high', ['default', 'turbo'])).toBeUndefined()
    expect(matchNearestEffort('high', [])).toBeUndefined()
  })
})

const catalog = {
  models: [{ id: 'm', name: 'M' }],
  controls: {
    modelId: 'm',
    defaultEffort: 'medium',
    effort: ['low', 'medium', 'high'].map(choice),
    fast: ['off', 'on'].map(choice),
  },
}

describe('a saved effort carried to a model that lacks it', () => {
  const effortOf = (effort: string) =>
    catalogSessionConfig(catalog, { model: 'm', effort }).find((o) => o.id === 'effort')
      ?.currentValue

  test('stays at the closest level instead of the default', async () => {
    expect(effortOf('xhigh')).toBe('high')
    expect(effortOf('gone')).toBe('medium')
    const { kept } = await offeredSessionConfig(async () => catalog, { effort: 'max' })

    expect(kept.effort).toBe('high')
  })

  test('is never claimed where only what was asked counts', async () => {
    const { kept, options } = await offeredSessionConfig(
      async () => catalog,
      { model: 'm', effort: 'xhigh' },
      true,
    )

    expect(kept).toEqual({ model: 'm' })
    expect(options.find((option) => option.id === 'effort')?.currentValue).toBe('')
  })

  test('only effort is carried: model and fast are offered or not', () => {
    const [model, , fast] = catalogSessionConfig(catalog, { model: 'gone', fast: 'max' })

    expect(model?.currentValue).toBe('m')
    expect(fast?.currentValue).toBe('off')
  })
})
