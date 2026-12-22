import assert from 'node:assert/strict'
import test from 'node:test'

import {
  choiceOf,
  choiceValue,
  parseTeamDefaultModel,
} from '../../../shared/mexerica/team-default-model.ts'

test('a server without the setting answers null, and the app shows nothing', () => {
  assert.deepEqual(parseTeamDefaultModel(null), { supported: false })
  assert.deepEqual(parseTeamDefaultModel({ error: 'route_not_found' }), { supported: false })
})

test('a server with the setting answers its value, or null when there is none', () => {
  assert.deepEqual(parseTeamDefaultModel({ defaultModel: null }), { supported: true, value: null })
  assert.deepEqual(parseTeamDefaultModel({ defaultModel: { runtimeId: 'rt', model: 'm' } }), {
    supported: true,
    value: { runtimeId: 'rt', model: 'm' },
  })
  assert.deepEqual(parseTeamDefaultModel({ defaultModel: { runtimeId: 'rt' } }), {
    supported: true,
    value: null,
  })
})

test('a choice keeps its connection and model apart, whatever they contain', () => {
  const pick = { runtimeId: 'local_a_b', model: 'openai/gpt-6.3:batch · x' }

  assert.deepEqual(choiceOf(choiceValue(pick)), pick)
  assert.equal(choiceOf('none'), null)
  assert.equal(choiceOf('[1,2]'), null)
})
