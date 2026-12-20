import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  inspectModel,
  modelSuggestions,
  replacementIfEligible,
} from '../image/mexerica/model-lifecycle.mjs'

test('Argon is not suggested and Carbon requires eligibility beyond its name in the list', () => {
  const models = ['gemini-4-argon', 'gemini-4-carbon', 'gemini-helium']
  assert.deepEqual(modelSuggestions('google', models), ['gemini-helium'])
  assert.deepEqual(modelSuggestions('google', models, { carbonEligible: true }), [
    'gemini-4-carbon',
    'gemini-helium',
  ])
  const argon = inspectModel('google', models[0])
  assert.equal(argon.action, 'confirm')
  assert.equal(argon.effectiveModel, 'gemini-4-carbon')
  assert.equal(replacementIfEligible(argon, []), undefined)
  assert.equal(replacementIfEligible(argon, ['gemini-4-carbon']), 'gemini-4-carbon')
})

test('Concentrate fallback removes Argon without assuming Carbon or changing a confirmed list', () => {
  const models = ['gemini-4-argon', 'gpt-6-sol']
  assert.deepEqual(modelSuggestions('concentrate-fallback', models), ['gpt-6-sol'])
  assert.deepEqual(modelSuggestions('concentrate', models), models)
  assert.equal(inspectModel('concentrate', 'gemini-4-argon'), undefined)
})

test('Opus 4.5 is not suggested and direct requests stop at the cutoff without a rewrite', () => {
  const before = Date.parse('2027-01-21T23:59:59.999Z')
  const cutoff = Date.parse('2027-01-22T00:00:00.000Z')
  const current = 'claude-opus-5-5'
  for (const opus of ['claude-opus-4-5', 'claude-opus-4-5-20251101']) {
    const retiring = inspectModel('anthropic', opus, before)
    assert.equal(retiring.status, 'retiring')
    assert.equal(retiring.action, 'keep')
    assert.equal(replacementIfEligible(retiring, ['claude-haiku-4-5']), undefined)
    assert.equal(replacementIfEligible(retiring, [current]), current)
    const retired = inspectModel('anthropic', opus, cutoff)
    assert.equal(retired.status, 'retired')
    assert.equal(retired.action, 'block')
    assert.deepEqual(modelSuggestions('anthropic', [opus, current], { now: before }), [current])
    assert.deepEqual(modelSuggestions('anthropic', [opus], { now: cutoff }), [])
    assert.deepEqual(modelSuggestions('partner', [opus], { now: cutoff }), [opus])
  }
  assert.equal(inspectModel('anthropic', 'claude-haiku-4-5', cutoff), undefined)
})

test('Grok aliases deduplicate without introducing IDs the connection did not list', () => {
  const alias = 'grok-4.20'
  const canonical = 'grok-4.20-0309-reasoning'
  assert.deepEqual(
    modelSuggestions('xai', [alias, 'grok-4.6', canonical, 'grok-4.6', 'grok-4.7']),
    ['grok-4.6', canonical, 'grok-4.7'],
  )
  assert.deepEqual(modelSuggestions('xai', [alias]), [alias])
  assert.equal(inspectModel('xai', alias).effectiveModel, canonical)
  assert.equal(inspectModel('xai', alias).action, 'keep')
})

test('retired Grok names report the effective model and require confirmation, never substitution', () => {
  for (const id of [
    'grok-4-1-fast-reasoning',
    'grok-4-1-fast-non-reasoning',
    'grok-4-fast-reasoning',
    'grok-4-fast-non-reasoning',
    'grok-4-0709',
    'grok-code-fast-1',
    'grok-3',
  ]) {
    const changed = inspectModel('xai', id)
    assert.equal(changed.effectiveModel, 'grok-4.3')
    assert.equal(changed.action, 'confirm')
    assert.equal(replacementIfEligible(changed, []), undefined)
    assert.equal(replacementIfEligible(changed, ['grok-4.3']), 'grok-4.3')
    assert.deepEqual(modelSuggestions('xai', [id]), [])
  }
  assert.deepEqual(inspectModel('xai', 'grok-4-fast-reasoning').settings, { effort: 'low' })
  assert.deepEqual(inspectModel('xai', 'grok-4-fast-non-reasoning').settings, { effort: 'none' })
  assert.deepEqual(modelSuggestions('partner', ['grok-3']), ['grok-3'])
})

test('Grok media aliases preserve operation metadata but Build and Fast are not key suggestions', () => {
  for (const id of ['grok-imagine-image-quality', 'grok-imagine-image-pro']) {
    const changed = inspectModel('xai', id)
    assert.equal(changed.effectiveModel, 'grok-imagine-image-2.0')
    assert.deepEqual(changed.settings, { quality: 'low' })
    assert.equal(changed.action, 'confirm')
  }
  assert.equal(
    inspectModel('xai', 'grok-voice-transcribe-1.0').effectiveModel,
    'grok-voice-transcribe-2.0',
  )
  assert.equal(inspectModel('xai', 'grok-voice-latest').effectiveModel, 'grok-voice-3.0')
  assert.equal(inspectModel('xai', 'grok-build-0.1').action, 'block')
  assert.equal(inspectModel('xai', 'grok-4.7-fast').action, 'block')
  assert.deepEqual(
    modelSuggestions('xai', [
      'grok-imagine-image-2.0-low',
      'grok-imagine-image-2.0',
      'grok-build-0.1',
      'grok-4.7-fast',
    ]),
    ['grok-imagine-image-2.0'],
  )
})
