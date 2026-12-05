import assert from 'node:assert/strict'
import { test } from 'node:test'

Object.assign(globalThis, {
  window: { addEventListener: () => undefined },
  localStorage: { getItem: () => 'pt-BR' },
})

const { LIVE_CALL_ERROR_CODES, liveCallErrorText } = await import('./live-call-errors.ts')

test('a live voice refusal reads in the language of the app', () => {
  assert.equal(liveCallErrorText('voice_key_invalid'), 'O provedor não aceitou esta chave.')
  assert.equal(
    liveCallErrorText('voice_provider_unreachable'),
    'Não foi possível falar com o provedor de voz. Tente de novo.',
  )
  assert.equal(liveCallErrorText(undefined), liveCallErrorText('anything_else'))
})

test('every known live voice refusal has its own translated text', () => {
  const failed = liveCallErrorText(undefined)
  const texts = LIVE_CALL_ERROR_CODES.map(liveCallErrorText)

  assert.equal(new Set([...texts, failed]).size, LIVE_CALL_ERROR_CODES.length + 1)
})
