import assert from 'node:assert/strict'
import { test } from 'node:test'

import { directorEfforts, directorModelState, moveModel } from './director-model-options.ts'

test('the picker never offers max or ultra', () => {
  assert.deepEqual(
    directorEfforts().map((choice) => choice.value),
    ['low', 'medium', 'high', 'xhigh'],
  )
  const state = directorModelState([{ value: 'opus', name: 'Opus' }], { model: 'opus' })
  const levels = state.options.find((option) => option.kind === 'effort')?.options ?? []

  assert.ok(levels.every((choice) => choice.value !== 'max' && choice.value !== 'ultra'))
})

test('the saved model shows even when the engine no longer lists it', () => {
  const state = directorModelState([{ value: 'a', name: 'A' }], { model: 'gone', effort: 'high' })
  const model = state.options.find((option) => option.kind === 'model')

  assert.equal(model?.currentValue, 'gone')
  assert.deepEqual(
    model?.options.map((choice) => choice.value),
    ['gone', 'a'],
  )
  assert.equal(state.options.find((option) => option.kind === 'effort')?.currentValue, 'high')
  assert.equal(
    directorModelState([], {}).options.some((option) => option.kind === 'model'),
    false,
    'an engine with no list offers only the level',
  )
})

test('models move up and down the fallback order, never past the ends', () => {
  const models = [{ engine: 'berga' as const }, { engine: 'codex' as const }]

  assert.deepEqual(moveModel(models, 1, -1), [{ engine: 'codex' }, { engine: 'berga' }])
  assert.equal(moveModel(models, 0, -1), models)
  assert.equal(moveModel(models, 1, 1), models)
})
