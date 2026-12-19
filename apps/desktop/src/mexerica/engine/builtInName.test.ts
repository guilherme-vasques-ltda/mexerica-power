import assert from 'node:assert/strict'
import test from 'node:test'

import { agentProvider } from '../../types/runtime.ts'

import { builtInAiName, shownEngineName } from './builtInName.ts'

test('a name the engine was saved under reads as the built-in AI', () => {
  assert.equal(builtInAiName(), 'Built-in AI')
  assert.equal(shownEngineName('Mexerica Engine'), 'Built-in AI')
  assert.equal(shownEngineName('Mexerica Engine 2'), 'Built-in AI 2')
  assert.equal(shownEngineName('Mexerica Engine in MacBook'), 'Built-in AI in MacBook')
  assert.equal(shownEngineName('Built-in engine · MacBook'), 'Built-in AI · MacBook')
  assert.equal(agentProvider('mexerica-engine').label, 'Built-in AI')
})

test('a name a person chose is left as it is', () => {
  for (const name of [
    'Mexerica Engineering',
    'Mexerica Engine spare',
    'My Mexerica Engine',
    'Studio',
  ])
    assert.equal(shownEngineName(name), name)
})
