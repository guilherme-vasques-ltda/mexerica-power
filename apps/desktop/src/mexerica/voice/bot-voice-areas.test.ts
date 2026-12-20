import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parseAreaBatch,
  parseAreaResults,
  parseAreaView,
} from '../../../shared/mexerica/voice/bot-voice-areas.ts'

import { controlsFor, parseBotVoiceAreas } from './bot-voice-area-offer.ts'
import { offerForOrigin, parseVoiceCapabilities } from './contract.ts'

test('only discovery version 1 opens the new voice areas; legacy offer remains available', () => {
  const offer = { version: 1, botVoice: 1, limits: { maxCallSeconds: 1800, silenceSeconds: 60 } }
  const areas = { version: 1, maxBots: 50, tools: { translation: false } }

  assert.equal(parseVoiceCapabilities({ voice: offer })?.botVoiceAreas, undefined)
  assert.equal(
    parseVoiceCapabilities({ voice: { ...offer, botVoiceAreas: { ...areas, version: 2 } } })
      ?.botVoice,
    1,
  )
  const confirmed = parseVoiceCapabilities({ voice: { ...offer, botVoiceAreas: areas } })

  assert.equal(confirmed?.botVoiceAreas?.tools?.translation, false)
  assert.equal(offerForOrigin('http://voice.test', confirmed)?.botVoiceAreas, undefined)
})

test('controls are bounded to the provider and model that announced them', () => {
  const draft = {
    version: 1,
    maxBots: 50,
    dictationModels: { openai: 'gpt-transcribe', xai: null, google: 'not a model id' },
    tuning: {
      readAloud: [
        { provider: 'elevenlabs', controls: { speed: { min: 0.7, max: 1.2, step: 0.05 } } },
        {
          provider: 'elevenlabs',
          model: 'fixture',
          controls: {
            tone: { values: ['natural', 'not offered'] },
            stability: { min: 1, max: 0, step: 1 },
          },
        },
      ],
    },
  }
  const parsed = parseBotVoiceAreas(draft)

  assert.deepEqual(parsed?.dictationModels, { openai: 'gpt-transcribe' })

  assert.ok(parsed)
  assert.deepEqual(controlsFor(parsed.tuning.readAloud, 'elevenlabs', 'fixture'), {
    tone: { values: ['natural'] },
  })
  assert.deepEqual(controlsFor(parsed.tuning.readAloud, 'elevenlabs', 'other'), {
    speed: { min: 0.7, max: 1.2, step: 0.05 },
  })
  assert.equal(controlsFor(parsed.tuning.readAloud, 'xai', null), undefined)
})

test('an inherited setting, a disabled setting and an invalid view are distinct', () => {
  assert.deepEqual(
    parseAreaView('readAloud', {
      value: { enabled: true, choice: null },
      revision: 'r0',
      inherited: true,
    }),
    { value: { enabled: true, choice: null }, revision: 'r0', inherited: true },
  )
  assert.deepEqual(
    parseAreaView('live', {
      value: { enabled: false, choice: null, silenceSeconds: 120 },
      revision: 'r1',
      inherited: false,
    })?.value,
    { enabled: false, choice: null, silenceSeconds: 120 },
  )
  assert.equal(
    parseAreaView('live', {
      value: { enabled: true, choice: {} },
      revision: 'r2',
      inherited: false,
    }),
    undefined,
  )
})

test('batch accepts distinct targets up to 50 and retains per-Bot undo receipts or failures', () => {
  const value = { transcription: true, translation: false }
  const bots = Array.from({ length: 50 }, (_, index) => ({ botId: `b${index}`, ifRevision: 'r0' }))

  assert.deepEqual(parseAreaBatch('tools', { value, bots }), { value, bots })
  assert.equal(
    parseAreaBatch('tools', { value, bots: [...bots, { botId: 'last', ifRevision: 'r1' }] }),
    undefined,
  )
  assert.equal(parseAreaBatch('tools', { value, bots: [bots[0], bots[0]] }), undefined)
  const results = parseAreaResults('tools', {
    results: [
      { botId: 'b0', ok: true, view: { value, revision: 'r1', inherited: false }, before: null },
      { botId: 'b1', ok: false, code: 'bot_voice_conflict' },
      { botId: 'b2', ok: true, view: { value, revision: 'r1' } },
    ],
  })

  assert.deepEqual(results.get('b0'), {
    botId: 'b0',
    ok: true,
    view: { value, revision: 'r1', inherited: false },
    before: null,
  })
  assert.deepEqual(results.get('b1'), { botId: 'b1', ok: false, code: 'bot_voice_conflict' })
  assert.equal(results.has('b2'), false)
})
