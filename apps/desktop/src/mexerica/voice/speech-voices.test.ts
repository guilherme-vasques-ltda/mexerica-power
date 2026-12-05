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
  assert.deepEqual(parseSpeechVoices({ voices: { xai, elevenlabs: { voices: 1 } } }), { xai })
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

test('a saved choice is read as the server confirms it', () => {
  assert.deepEqual(parseSpeechChoice({ model: null, voice: 'ara' }), { model: null, voice: 'ara' })
  assert.throws(() => parseSpeechChoice({ model: null }))
  assert.throws(() => parseSpeechChoice(undefined))
})

test('voice names read with a capital, as people see them', () => {
  assert.equal(voiceLabel('marin'), 'Marin')
  assert.equal(voiceLabel('Kore'), 'Kore')
})
