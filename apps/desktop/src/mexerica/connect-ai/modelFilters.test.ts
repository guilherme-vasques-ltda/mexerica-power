import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULT_MODEL_FILTERS, hiddenByFilters, kindsIn } from './modelFilters.ts'

test('batch, free and TEE variants are hidden by default and each filter can show them', () => {
  const ids = ['openai/gpt-x', 'openai/gpt-x:batch', 'deepseek/v4:free', 'meta/llama:tee']

  assert.deepEqual(
    ids.filter((id) => !hiddenByFilters(id, DEFAULT_MODEL_FILTERS)),
    ['openai/gpt-x'],
  )
  assert.deepEqual(
    ids.filter((id) => !hiddenByFilters(id, { batch: false, freeTee: true })),
    ['openai/gpt-x', 'openai/gpt-x:batch'],
  )
  assert.deepEqual(
    ids.filter((id) => !hiddenByFilters(id, { batch: true, freeTee: false })),
    ['openai/gpt-x', 'deepseek/v4:free', 'meta/llama:tee'],
  )
})

test('a name that only contains the word is not a variant', () => {
  assert.equal(hiddenByFilters('vendor/free-model', DEFAULT_MODEL_FILTERS), false)
  assert.equal(hiddenByFilters('vendor/batcher', DEFAULT_MODEL_FILTERS), false)
})

test('a model with no type counts as text and types keep a fixed order', () => {
  assert.deepEqual(kindsIn([{ kind: 'video' }, {}, { kind: 'image' }]), ['text', 'image', 'video'])
  assert.deepEqual(kindsIn([]), [])
})
