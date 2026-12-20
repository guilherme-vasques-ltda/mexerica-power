import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseSpeechChoice, parseSpeechVoices, voiceLabel } from './speech-voices.ts'

const openai = {
  models: ['gpt-4o-mini-tts'],
  voices: ['marin', 'cedar'],
  chosen: { model: 'gpt-4o-mini-tts', voice: 'cedar' },
}
const xai = { models: [], voices: ['eve', 'ara'], chosen: { model: null, voice: 'eve' } }

test('reads each offered provider with its models, voices and the person’s choice', () => {
  assert.deepEqual(parseSpeechVoices({ voices: { openai, xai } }), { openai, xai })
  assert.deepEqual(parseSpeechVoices({ voices: {} }), {})
})

test('a provider this app does not know is left out, and a broken entry fails the answer', () => {
  assert.deepEqual(parseSpeechVoices({ voices: { xai, deepgram: { voices: 1 } } }), { xai })
  for (const broken of [
    null,
    { voices: [] },
    { voices: { xai: { ...xai, voices: [] } } },
    { voices: { xai: { ...xai, models: 'none' } } },
    { voices: { xai: { ...xai, chosen: { voice: '' } } } },
    { voices: { openai: { ...openai, chosen: { model: 4, voice: 'marin' } } } },
  ])
    assert.throws(() => parseSpeechVoices(broken), JSON.stringify(broken))
})

const elevenlabs = {
  models: ['eleven_v4_turbo', 'eleven_v4'],
  voices: ['AccountVoice0001', 'AccountVoice0002'],
  chosen: { model: 'eleven_v4_turbo', voice: 'AccountVoice0001' },
}

test('voices of the person’s own account come with their names; a server before them has none', () => {
  const named = { ...elevenlabs, labels: { AccountVoice0001: 'Rachel', AccountVoice0002: 'Adam' } }

  assert.deepEqual(parseSpeechVoices({ voices: { elevenlabs: named } }), { elevenlabs: named })
  assert.deepEqual(parseSpeechVoices({ voices: { elevenlabs, xai } }), { elevenlabs, xai })
  assert.equal(voiceLabel('AccountVoice0002', named.labels), 'Adam')
})

test('a name for a voice not listed, or not plain short text, is left out', () => {
  const labels = {
    AccountVoice0001: 'Rachel',
    AccountVoice0002: 'x'.repeat(81),
    Elsewhere000001: 'Other',
    AccountVoice0003: 4,
  }

  assert.deepEqual(parseSpeechVoices({ voices: { elevenlabs: { ...elevenlabs, labels } } }), {
    elevenlabs: { ...elevenlabs, labels: { AccountVoice0001: 'Rachel' } },
  })
  assert.deepEqual(
    parseSpeechVoices({ voices: { elevenlabs: { ...elevenlabs, labels: ['Rachel'] } } }),
    { elevenlabs },
  )
})

test('a saved choice is read as the server confirms it', () => {
  assert.deepEqual(parseSpeechChoice({ model: null, voice: 'ara' }), { model: null, voice: 'ara' })
  assert.throws(() => parseSpeechChoice({ model: null }))
  assert.throws(() => parseSpeechChoice(undefined))
})

test('voice names read with a capital, as people see them', () => {
  assert.equal(voiceLabel('marin'), 'Marin')
  assert.equal(voiceLabel('Kore'), 'Kore')
})
