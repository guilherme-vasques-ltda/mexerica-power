import { afterEach, describe, expect, test } from 'bun:test'

import { mexericaVoiceConfig } from './mexerica-voice'

const keys = [
  'MEXERICA_VOICE',
  'MEXERICA_VOICE_REALTIME',
  'MEXERICA_VOICE_TTS',
  'MEXERICA_VOICE_STT',
  'MEXERICA_VOICE_MAX_CALL_SECONDS',
  'MEXERICA_VOICE_SILENCE_SECONDS',
  'MEXERICA_VOICE_SILENCE_MAX_SECONDS',
]
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

describe('mexericaVoiceConfig', () => {
  test('everything is off by default', () => {
    for (const key of keys) delete process.env[key]

    expect(mexericaVoiceConfig()).toEqual({
      enabled: false,
      realtime: false,
      tts: false,
      stt: false,
      maxCallSeconds: 1800,
      silenceSeconds: 60,
      silenceMaxSeconds: 300,
      maxCalls: 20,
      maxCallsPerPerson: 1,
    })
  })

  test('a part switch does nothing while the area is off', () => {
    delete process.env.MEXERICA_VOICE
    process.env.MEXERICA_VOICE_REALTIME = 'true'
    process.env.MEXERICA_VOICE_TTS = 'true'
    process.env.MEXERICA_VOICE_STT = 'true'

    expect(mexericaVoiceConfig()).toMatchObject({ realtime: false, tts: false, stt: false })
    process.env.MEXERICA_VOICE = 'true'
    expect(mexericaVoiceConfig()).toMatchObject({
      enabled: true,
      realtime: true,
      tts: true,
      stt: true,
    })
  })

  test('the limits stay inside the factory ceilings', () => {
    process.env.MEXERICA_VOICE_MAX_CALL_SECONDS = '600'
    process.env.MEXERICA_VOICE_SILENCE_SECONDS = '30'
    expect(mexericaVoiceConfig()).toMatchObject({ maxCallSeconds: 600, silenceSeconds: 30 })
    process.env.MEXERICA_VOICE_MAX_CALL_SECONDS = '90'
    expect(mexericaVoiceConfig().maxCallSeconds).toBe(60)
    process.env.MEXERICA_VOICE_MAX_CALL_SECONDS = '86400'
    expect(() => mexericaVoiceConfig()).toThrow()
  })

  test('the silence a person may pick has its own ceiling', () => {
    process.env.MEXERICA_VOICE_SILENCE_MAX_SECONDS = '120'
    expect(mexericaVoiceConfig().silenceMaxSeconds).toBe(120)
    process.env.MEXERICA_VOICE_SILENCE_MAX_SECONDS = '5'
    expect(() => mexericaVoiceConfig()).toThrow()
  })
})
