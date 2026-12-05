import assert from 'node:assert/strict'
import { test } from 'node:test'

import { localVoice, readAloudVoice, speakableText, speechChunks } from './read-aloud.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'

const voice: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: ['openai', 'google'],
  stt: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const key = (provider: VoiceKey['provider'], status: VoiceKey['status'] = 'ok'): VoiceKey => ({
  provider,
  last4: 'WXYZ',
  status,
  checkedAt: '2026-12-05T12:00:00.000Z',
})

test('a provider reads aloud only when chosen, offered and with a working key', () => {
  assert.equal(readAloudVoice('openai', voice, [key('openai')]), 'openai')
  assert.equal(readAloudVoice('device', voice, [key('openai')]), 'device')
  assert.equal(readAloudVoice('xai', voice, [key('xai')]), 'device')
  assert.equal(readAloudVoice('google', voice, [key('google', 'invalid')]), 'device')
  assert.equal(readAloudVoice('google', voice, undefined), 'device')
  assert.equal(readAloudVoice('openai', null, [key('openai')]), 'device')
})

test('what is heard leaves code and link targets out', () => {
  assert.equal(
    speakableText(
      '## Pronto\n\nVeja [o PR](https://example.test/1) e rode `bun test`:\n\n```sh\nbun test\n```\n\n- **feito**',
    ),
    'Pronto\nVeja o PR e rode bun test:\nfeito',
  )
})

test('long text is split at sentence ends into parts the server accepts', () => {
  const sentence = 'Uma frase curta. '
  const text = sentence.repeat(400)
  const parts = speechChunks(text, 1000)

  assert.ok(parts.every((part) => part.length <= 1000))
  assert.ok(parts.every((part) => part.endsWith('.')))
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), text.trim())
})

test('the computer reads only with a voice of its own, never a network one', () => {
  const voice = (lang: string, localService: boolean, isDefault = false) => ({
    lang,
    localService,
    default: isDefault,
  })
  const online = voice('pt-BR', false)
  const ownPt = voice('pt-PT', true)
  const ownEn = voice('en-US', true, true)

  assert.equal(localVoice([online, ownEn, ownPt], 'pt-BR'), ownPt)
  assert.equal(localVoice([online, ownEn], 'pt-BR'), ownEn)
  assert.equal(localVoice([online], 'pt-BR'), null)
})

test('a part never ends inside a character made of two UTF-16 units', () => {
  const parts = speechChunks(`${'a'.repeat(9)}😀`, 10)

  assert.ok(parts.every((part) => part.isWellFormed()))
  assert.equal(parts.join(''), `${'a'.repeat(9)}😀`)
})
