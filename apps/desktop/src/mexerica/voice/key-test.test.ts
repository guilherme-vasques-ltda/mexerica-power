import assert from 'node:assert/strict'
import { test } from 'node:test'

import { voiceKeyPageLabel, voiceKeyTestFailed, voiceKeyTested } from './key-test.ts'

test('a finished test says whether the key works', () => {
  assert.deepEqual(
    voiceKeyTested({ provider: 'openai', last4: 'WXYZ', status: 'ok', checkedAt: '' }),
    {
      ok: true,
      text: 'This key works.',
    },
  )
  assert.deepEqual(
    voiceKeyTested({ provider: 'openai', last4: 'WXYZ', status: 'invalid', checkedAt: '' }),
    {
      ok: false,
      text: 'The provider did not accept this key.',
    },
  )
})

test('a test without a verdict reads only the error code', () => {
  assert.equal(
    voiceKeyTestFailed('voice_provider_unreachable').text,
    'Could not reach the voice provider. Try again.',
  )
  assert.equal(
    voiceKeyTestFailed('voice_provider_limited').text,
    'The provider is limiting requests. Wait a few minutes and try again.',
  )
  assert.equal(
    voiceKeyTestFailed('voice_key_checks_limited').text,
    'Too many key checks. Try again later.',
  )
  assert.equal(voiceKeyTestFailed('voice_offline').text, 'Could not test the key. Try again.')
  assert.equal(voiceKeyTestFailed(undefined).text, 'Could not test the key. Try again.')
})

test('each provider has its own key link text', () => {
  assert.deepEqual((['openai', 'google', 'xai'] as const).map(voiceKeyPageLabel), [
    'Get an OpenAI key',
    'Get a Google key',
    'Get a Grok (xAI) key',
  ])
})
