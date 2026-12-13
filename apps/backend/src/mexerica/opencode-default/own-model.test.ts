import { describe, expect, test } from 'bun:test'

import {
  catalogSessionConfig,
  offeredSessionConfig,
} from '@/lib/claude-code-preview/session-config-catalog'

import { isOpenCodeOwnModel } from './own-model'

import type { RuntimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'

const catalogOn = (modelId: string): RuntimeModelCatalog => ({
  models: [
    { id: 'opencode/big-pickle', name: 'OpenCode/Big Pickle' },
    { id: 'opencode/beam-free', name: 'OpenCode/Beam Free' },
    { id: 'mexerica-ai/mexerica', name: 'IA do Mexerica/mexerica' },
  ],
  controls: { modelId, effort: [], fast: [] },
})

describe('a new Bot on OpenCode’s own default model (MEP-559)', () => {
  test('only OpenCode’s own provider is its default', () => {
    expect(isOpenCodeOwnModel('opencode/big-pickle')).toBe(true)
    expect(isOpenCodeOwnModel('mexerica-ai/mexerica')).toBe(false)
    expect(isOpenCodeOwnModel('anthropic/claude-sonnet')).toBe(false)
    expect(isOpenCodeOwnModel('default')).toBe(false)
    expect(isOpenCodeOwnModel(undefined)).toBe(false)
  })

  test('the picker lists the models but does not show the default as chosen', () => {
    const [model] = catalogSessionConfig(catalogOn('opencode/big-pickle'), {})

    expect(model).toMatchObject({ id: 'model', kind: 'model', currentValue: '' })
    expect(model?.options.map((choice) => choice.value)).toEqual([
      'opencode/big-pickle',
      'opencode/beam-free',
      'mexerica-ai/mexerica',
    ])
  })

  test('a model somebody picked is shown, even OpenCode’s own', () => {
    for (const picked of ['opencode/big-pickle', 'opencode/beam-free', 'mexerica-ai/mexerica'])
      expect(
        catalogSessionConfig(catalogOn('opencode/big-pickle'), { model: picked })[0]?.currentValue,
      ).toBe(picked)
  })

  test('a model of ours or of the person’s that the runtime starts on is still shown', () => {
    expect(catalogSessionConfig(catalogOn('mexerica-ai/mexerica'), {})[0]?.currentValue).toBe(
      'mexerica-ai/mexerica',
    )
  })

  test('nothing is saved for the Bot until somebody picks', async () => {
    const offered = await offeredSessionConfig(async () => catalogOn('opencode/big-pickle'), {})

    expect(offered.kept).toEqual({})
    expect(offered.options[0]?.currentValue).toBe('')

    const picked = await offeredSessionConfig(async () => catalogOn('opencode/big-pickle'), {
      model: 'opencode/big-pickle',
    })

    expect(picked.kept).toEqual({ model: 'opencode/big-pickle' })
    expect(picked.options[0]?.currentValue).toBe('opencode/big-pickle')
  })
})
