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

test('only a missing conversation gets a chat error, never arbitrary server text', async () => {
  const { voiceErrorCode } = await import('../../../electron/mexerica/voice-errors.ts')
  const code = (message: string) => voiceErrorCode({ error: { code: 'not_found', message } })

  assert.equal(liveCallErrorText(code('Conversation not found')), 'Conversa não encontrada.')
  assert.equal(code('Live calls are not available'), 'not_found')
  assert.equal(code('Conversation not found: private detail'), 'not_found')
})

test('every known live voice refusal has its own translated text', () => {
  const failed = liveCallErrorText(undefined)
  const texts = LIVE_CALL_ERROR_CODES.map(liveCallErrorText)

  assert.equal(new Set([...texts, failed]).size, LIVE_CALL_ERROR_CODES.length + 1)
})

test('an error toast reads the voice refusals in the language of the app, and only those', async () => {
  const { voiceErrorText, VOICE_WHILE_DELETING } = await import('./live-call-errors.ts')

  assert.equal(
    voiceErrorText('account_deletion_pending', VOICE_WHILE_DELETING),
    'Não dá para usar a voz enquanto esta conta está sendo excluída.',
  )
  assert.equal(
    voiceErrorText('account_deletion_pending', 'This account is being deleted'),
    undefined,
  )
  assert.equal(
    voiceErrorText('voice_calls_limited', 'Too many calls in the last hour; try again later'),
    'Muitos pedidos de voz em pouco tempo. Tente de novo mais tarde.',
  )
  assert.equal(voiceErrorText('not_found', 'Conversation not found'), undefined)
  assert.equal(voiceErrorText('ai_consent_required', 'Consent needed'), undefined)
  assert.equal(voiceErrorText('voice_something_new', 'New'), undefined)
})

test('a voice request the provider, the consent or the server turned down reads in the language of the app', async () => {
  const { voiceErrorText } = await import('./live-call-errors.ts')
  const { VOICE_ERRORS } = await import('../../../electron/mexerica/voice-errors.ts')
  const text = (code: string) => voiceErrorText(code, VOICE_ERRORS[code] ?? '')

  assert.equal(
    text('voice_provider_unreachable'),
    'Não foi possível falar com o provedor de voz. Tente de novo.',
  )
  assert.equal(
    text('ai_consent_required'),
    'Aceite o compartilhamento com IA em Configurações para usar a voz.',
  )
  assert.equal(text('not_found'), 'A voz não está disponível neste servidor.')
  assert.equal(text('voice_key_invalid'), 'O provedor não aceitou esta chave.')
  assert.equal(
    text('voice_provider_no_credit'),
    'Sua conta neste provedor está sem saldo. Adicione saldo lá e tente de novo.',
  )
  assert.equal(text('voice_voice_unavailable'), 'Esta voz não está mais disponível. Escolha outra.')
  assert.equal(text('voice_call_active'), 'Encerre a ligação em andamento antes de iniciar outra.')
  assert.equal(
    text('voice_cost_cap_reached'),
    'Você atingiu o teto mensal de voz que definiu. Aumente ou tire o teto em Configurações > Voz.',
  )
  assert.notEqual(text('voice_call_active'), text('voice_relay_busy'))
  assert.equal(
    text('account_deletion_pending'),
    'Não dá para usar a voz enquanto esta conta está sendo excluída.',
  )
})
