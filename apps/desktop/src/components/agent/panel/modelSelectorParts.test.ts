import assert from 'node:assert/strict'
import { test } from 'node:test'

import { modelHint, modelName, unconfirmedModelName } from './modelSelectorParts.ts'

import type { SessionConfigOption } from '../../../api/session-config-types.ts'

const model: SessionConfigOption = {
  id: 'model',
  name: 'Model',
  kind: 'model',
  currentValue: 'default',
  options: [
    { value: 'default', name: 'Default' },
    { value: 'sonnet', name: 'Sonnet' },
  ],
}

test('an acknowledged Default without a concrete model keeps the runtime label', () => {
  assert.equal(modelName(model), 'Default')
  assert.equal(
    modelName({ ...model, options: [{ value: 'default', name: 'Default (recommended)' }] }),
    'Default (recommended)',
  )
})

test('a Default that identifies its concrete model still shows that model', () => {
  assert.equal(
    modelName({
      ...model,
      options: [
        { value: 'default', name: 'Default', description: 'Uses Sonnet' },
        { value: 'sonnet', name: 'Sonnet' },
      ],
    }),
    'Sonnet',
  )
})

test('concrete and unlisted current models retain their acknowledged names', () => {
  assert.equal(modelName({ ...model, currentValue: 'sonnet' }), 'Sonnet')
  assert.equal(modelName({ ...model, currentValue: 'new-model' }), 'new-model')
})

// #3807: an empty model list said "send a message to start"; it now says why there is none.
test('a picker with nothing to set says why, and nothing without a reason', () => {
  assert.equal(
    modelHint('dormant', false, false, false, 'unreported'),
    'Waiting for this computer to report its models…',
  )
  assert.equal(
    modelHint('ready', false, false, false, 'signed-out'),
    'This AI is signed out on its computer. Sign in there to choose a model.',
  )
  assert.equal(
    modelHint('dormant', false, false, false, 'undiscovered'),
    'Couldn’t load this AI’s models. Make sure it’s signed in and up to date, then try again.',
  )
  assert.equal(modelHint('dormant', false, false, false), undefined, 'no reason, no hint')
  // Grok lists effort and no model: that effort applies when the session starts.
  assert.equal(modelHint('dormant', false, false, true, 'unreported'), undefined)
  assert.equal(modelHint('dormant', true, false, false, 'unreported'), undefined)
})

test('a Pi conversation without a confirmed model says so instead of naming the saved or first one', () => {
  const unconfirmed = { ...model, currentValue: '' }

  assert.equal(unconfirmedModelName('pi', unconfirmed), 'Model not confirmed')
  assert.equal(unconfirmedModelName('pi', model), undefined)
  assert.equal(unconfirmedModelName('pi', undefined), undefined)
  for (const provider of ['opencode', 'hermes', 'claude-code', undefined])
    assert.equal(unconfirmedModelName(provider, unconfirmed), undefined, String(provider))
  assert.equal(modelName(unconfirmed), '', 'nothing from the list stands in for it')
})
