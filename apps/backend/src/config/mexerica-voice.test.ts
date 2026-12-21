import { afterEach, describe, expect, test } from 'bun:test'

import { bergaActsAllowed, mexericaVoiceConfig } from './mexerica-voice'

const keys = [
  'MEXERICA_VOICE',
  'MEXERICA_VOICE_REALTIME',
  'MEXERICA_VOICE_REALTIME_PROVIDERS',
  'MEXERICA_VOICE_READ_ALOUD_PROVIDERS',
  'MEXERICA_VOICE_TRANSCRIPTION_PROVIDERS',
  'MEXERICA_VOICE_DICTATION_PROVIDERS',
  'MEXERICA_VOICE_META_DICTATION_AUTHORIZED',
  'MEXERICA_VOICE_TTS',
  'MEXERICA_VOICE_STT',
  'MEXERICA_VOICE_MAX_CALL_SECONDS',
  'MEXERICA_VOICE_SILENCE_SECONDS',
  'MEXERICA_VOICE_SILENCE_MAX_SECONDS',
  'MEXERICA_VOICE_GEMINI_BOT',
  'MEXERICA_VOICE_BERGA',
  'MEXERICA_VOICE_BERGA_ACTS',
  'MEXERICA_VOICE_BERGA_ACTS_ALLOWLIST',
  'MEXERICA_VOICE_SETTINGS_V2',
  'MEXERICA_VOICE_BOT_VOICE',
  'MEXERICA_VOICE_AUDIO_TOOLS',
  'MEXERICA_VOICE_AUDIO_TOOLS_DAILY_LIMIT',
  'MEXERICA_VOICE_COST',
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
      realtimeProviders: ['openai'],
      readAloudProviders: [
        'google',
        'xai',
        'elevenlabs',
        'openai',
        'deepgram',
        'openrouter',
        'vercel',
      ],
      transcriptionProviders: ['mamute', 'deepgram'],
      dictationProviders: [
        'openai',
        'google',
        'xai',
        'deepgram',
        'elevenlabs',
        'meta',
        'openrouter',
        'vercel',
      ],
      metaDictationAuthorized: false,
      tts: false,
      stt: false,
      maxCallSeconds: 1800,
      silenceSeconds: 60,
      silenceMaxSeconds: 300,
      maxCalls: 20,
      maxCallsPerPerson: 1,
      geminiBot: false,
      settingsV2: true,
      botVoice: true,
      audioTools: false,
      audioToolsDailyLimit: 20,
      berga: false,
      bergaActs: false,
      cost: false,
    })
  })

  test('the voice cost screen is on with voice by default and has a switch to turn it off', () => {
    process.env.MEXERICA_VOICE = 'true'
    delete process.env.MEXERICA_VOICE_COST
    expect(mexericaVoiceConfig().cost).toBe(true)
    process.env.MEXERICA_VOICE_COST = 'false'
    expect(mexericaVoiceConfig().cost).toBe(false)
    process.env.MEXERICA_VOICE = 'false'
    process.env.MEXERICA_VOICE_COST = 'true'
    expect(mexericaVoiceConfig().cost).toBe(false)
  })

  test('the audio tools for Bots are on with voice by default, with a daily limit per Bot', () => {
    process.env.MEXERICA_VOICE = 'true'
    delete process.env.MEXERICA_VOICE_AUDIO_TOOLS
    delete process.env.MEXERICA_VOICE_AUDIO_TOOLS_DAILY_LIMIT
    expect(mexericaVoiceConfig()).toMatchObject({ audioTools: true, audioToolsDailyLimit: 20 })
    process.env.MEXERICA_VOICE_AUDIO_TOOLS = 'false'
    process.env.MEXERICA_VOICE_AUDIO_TOOLS_DAILY_LIMIT = '5'
    expect(mexericaVoiceConfig()).toMatchObject({ audioTools: false, audioToolsDailyLimit: 5 })
  })

  test('a call reaches the Berga by default, has a switch to turn it off, and never does with the area off', () => {
    process.env.MEXERICA_VOICE = 'true'
    delete process.env.MEXERICA_VOICE_BERGA
    expect(mexericaVoiceConfig().berga).toBe(true)
    process.env.MEXERICA_VOICE_BERGA = 'false'
    expect(mexericaVoiceConfig().berga).toBe(false)
    process.env.MEXERICA_VOICE_BERGA = 'true'
    expect(mexericaVoiceConfig().berga).toBe(true)
    process.env.MEXERICA_VOICE = 'false'
    expect(mexericaVoiceConfig().berga).toBe(false)
  })

  test('what the Berga may do by voice has a switch of its own, on by default, which needs the call to reach it', () => {
    const [team, person] = ['a'.repeat(24), 'b'.repeat(24)]
    const pair = `${team}:${person}`

    process.env.MEXERICA_VOICE = 'true'
    delete process.env.MEXERICA_VOICE_BERGA
    delete process.env.MEXERICA_VOICE_BERGA_ACTS
    // With no list, or an empty one, it is on for everyone.
    for (const everyone of [undefined, '', '  ']) {
      if (everyone === undefined) delete process.env.MEXERICA_VOICE_BERGA_ACTS_ALLOWLIST
      else process.env.MEXERICA_VOICE_BERGA_ACTS_ALLOWLIST = everyone
      const all = mexericaVoiceConfig()

      expect(all.bergaActs).toBe(true)
      expect(all.bergaActsFor).toBeUndefined()
      expect(bergaActsAllowed(all, team, person)).toBe(true)
      expect(bergaActsAllowed(all, undefined, 'anyone')).toBe(true)
    }
    process.env.MEXERICA_VOICE_BERGA_ACTS = 'false'
    expect(mexericaVoiceConfig().bergaActs).toBe(false)
    expect(bergaActsAllowed(mexericaVoiceConfig(), team, person)).toBe(false)
    delete process.env.MEXERICA_VOICE_BERGA_ACTS
    // A list that was written and holds no valid pair is nobody, never everyone.
    for (const none of [' , ', 'everyone', '*', team, `${pair}:x`, `${'A'.repeat(24)}:${person}`]) {
      process.env.MEXERICA_VOICE_BERGA_ACTS_ALLOWLIST = none
      const nobody = mexericaVoiceConfig()

      expect(nobody).toMatchObject({ bergaActs: true, bergaActsFor: [] })
      expect(bergaActsAllowed(nobody, team, person)).toBe(false)
    }
    process.env.MEXERICA_VOICE_BERGA_ACTS_ALLOWLIST = ` ${pair}, nobody ,${pair}`
    const some = mexericaVoiceConfig()

    expect(some).toMatchObject({ bergaActs: true, bergaActsFor: [pair] })
    expect(bergaActsAllowed(some, team, person)).toBe(true)
    expect(bergaActsAllowed(some, person, team)).toBe(false)
    expect(bergaActsAllowed(some, undefined, person)).toBe(false)
    expect(bergaActsAllowed({ ...some, bergaActs: false }, team, person)).toBe(false)
    expect(bergaActsAllowed({ ...some, berga: false }, team, person)).toBe(false)
    process.env.MEXERICA_VOICE_BERGA = 'false'
    expect(mexericaVoiceConfig().bergaActs).toBe(false)
  })

  test('the voice per Bot is on by default and has a switch to turn it off', () => {
    process.env.MEXERICA_VOICE = 'true'
    delete process.env.MEXERICA_VOICE_BOT_VOICE
    expect(mexericaVoiceConfig().botVoice).toBe(true)
    process.env.MEXERICA_VOICE_BOT_VOICE = 'false'
    expect(mexericaVoiceConfig().botVoice).toBe(false)
  })

  test('the live provider list defaults to OpenAI and preserves an explicit restriction', () => {
    delete process.env.MEXERICA_VOICE_REALTIME_PROVIDERS
    expect(mexericaVoiceConfig().realtimeProviders).toEqual(['openai'])
    process.env.MEXERICA_VOICE_REALTIME_PROVIDERS = 'google, openai, google'
    expect(mexericaVoiceConfig().realtimeProviders).toEqual(['google', 'openai'])
    process.env.MEXERICA_VOICE_REALTIME_PROVIDERS = ', '
    expect(mexericaVoiceConfig().realtimeProviders).toEqual([])
  })

  test('reading aloud with Google, Grok and ElevenLabs is on by default and one list turns it off', () => {
    delete process.env.MEXERICA_VOICE_READ_ALOUD_PROVIDERS
    expect(mexericaVoiceConfig().readAloudProviders).toEqual([
      'google',
      'xai',
      'elevenlabs',
      'openai',
      'deepgram',
      'openrouter',
      'vercel',
    ])
    process.env.MEXERICA_VOICE_READ_ALOUD_PROVIDERS = 'xai, google, xai'
    expect(mexericaVoiceConfig().readAloudProviders).toEqual(['xai', 'google'])
    process.env.MEXERICA_VOICE_READ_ALOUD_PROVIDERS = 'none'
    expect(mexericaVoiceConfig().readAloudProviders).toEqual(['none'])
  })

  test('Mamute and Deepgram may both be picked for transcription by default, and one list narrows it', () => {
    delete process.env.MEXERICA_VOICE_TRANSCRIPTION_PROVIDERS
    expect(mexericaVoiceConfig().transcriptionProviders).toEqual(['mamute', 'deepgram'])
    process.env.MEXERICA_VOICE_TRANSCRIPTION_PROVIDERS = 'mamute, mamute'
    expect(mexericaVoiceConfig().transcriptionProviders).toEqual(['mamute'])
    process.env.MEXERICA_VOICE_TRANSCRIPTION_PROVIDERS = 'none'
    expect(mexericaVoiceConfig().transcriptionProviders).toEqual(['none'])
  })

  test('the dictation list keeps only the providers it names', () => {
    delete process.env.MEXERICA_VOICE_DICTATION_PROVIDERS
    expect(mexericaVoiceConfig().dictationProviders).toEqual([
      'openai',
      'google',
      'xai',
      'deepgram',
      'elevenlabs',
      'meta',
      'openrouter',
      'vercel',
    ])
    process.env.MEXERICA_VOICE_DICTATION_PROVIDERS = ' deepgram, meta , deepgram'
    expect(mexericaVoiceConfig().dictationProviders).toEqual(['deepgram', 'meta'])
    process.env.MEXERICA_VOICE_DICTATION_PROVIDERS = ' , '
    expect(mexericaVoiceConfig().dictationProviders).toEqual([])
    delete process.env.MEXERICA_VOICE_DICTATION_PROVIDERS
  })

  test('listing Meta does not replace specific approval from the installation operator', () => {
    process.env.MEXERICA_VOICE = 'true'
    process.env.MEXERICA_VOICE_DICTATION_PROVIDERS = 'meta'
    delete process.env.MEXERICA_VOICE_META_DICTATION_AUTHORIZED
    expect(mexericaVoiceConfig().metaDictationAuthorized).toBe(false)
    process.env.MEXERICA_VOICE_META_DICTATION_AUTHORIZED = 'true'
    expect(mexericaVoiceConfig().metaDictationAuthorized).toBe(true)
    process.env.MEXERICA_VOICE_META_DICTATION_AUTHORIZED = 'false'
    expect(mexericaVoiceConfig().metaDictationAuthorized).toBe(false)
  })

  test('the Voice screen in blocks is on by default and has a switch to turn it off', () => {
    process.env.MEXERICA_VOICE = 'true'
    delete process.env.MEXERICA_VOICE_SETTINGS_V2
    expect(mexericaVoiceConfig().settingsV2).toBe(true)
    process.env.MEXERICA_VOICE_SETTINGS_V2 = 'false'
    expect(mexericaVoiceConfig().settingsV2).toBe(false)
  })

  test('Gemini calls reach the Bot only with its own switch, and never while the area is off', () => {
    process.env.MEXERICA_VOICE = 'true'
    delete process.env.MEXERICA_VOICE_GEMINI_BOT
    expect(mexericaVoiceConfig().geminiBot).toBe(false)
    process.env.MEXERICA_VOICE_GEMINI_BOT = 'true'
    expect(mexericaVoiceConfig().geminiBot).toBe(true)
    delete process.env.MEXERICA_VOICE
    expect(mexericaVoiceConfig().geminiBot).toBe(false)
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
