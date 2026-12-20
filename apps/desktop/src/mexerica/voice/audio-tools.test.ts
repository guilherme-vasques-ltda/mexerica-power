import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
  AUDIO_CHOICE_OFF,
  audioServiceState,
  chosenTools,
  parseAudioChoice,
  parseAudioToolsOffer,
  parseBotAudioTools,
  withMode,
  withPicked,
  withTool,
} from './audio-tools.ts'
import { parseVoiceCapabilities } from './contract.ts'

const base = {
  version: 1,
  call: [],
  keys: ['elevenlabs'],
  realtime: [],
  tts: [],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const offer = {
  services: ['elevenlabs'],
  tools: ['speech', 'sound_effects', 'clean_audio'],
  dailyLimit: 20,
}

describe('the audio tools offer, both ways', () => {
  test("this app reads the server's offer, and a server without it keeps the block coming soon", () => {
    assert.deepEqual(
      parseVoiceCapabilities({ voice: { ...base, audioTools: offer } })?.audioTools,
      offer,
    )
    assert.equal(parseVoiceCapabilities({ voice: base })?.audioTools, undefined)
  })

  test('a newer server offering more keeps what this app knows; a broken offer is none', () => {
    assert.deepEqual(
      parseAudioToolsOffer({
        ...offer,
        services: ['elevenlabs', 'later'],
        tools: ['music', 'speech'],
      }),
      { services: ['elevenlabs'], tools: ['speech'], dailyLimit: 20 },
    )
    for (const broken of [
      { ...offer, services: ['later'] },
      { ...offer, tools: [] },
      { ...offer, dailyLimit: 0 },
      { ...offer, dailyLimit: '20' },
      null,
    ])
      assert.equal(parseAudioToolsOffer(broken), undefined)
  })

  test('a choice is read whole, or as off', () => {
    const all = {
      enabled: true,
      tools: ['speech'],
      skill: false,
      bots: { mode: 'all', except: ['b1'] },
    }

    assert.deepEqual(parseAudioChoice({ choice: all }), all)
    assert.deepEqual(
      parseAudioChoice({ choice: { ...all, bots: { mode: 'any' } } }),
      AUDIO_CHOICE_OFF,
    )
    assert.deepEqual(parseAudioChoice({ choice: { ...all, enabled: 'yes' } }), AUDIO_CHOICE_OFF)
    assert.deepEqual(parseAudioChoice(null), AUDIO_CHOICE_OFF)
  })

  test("a Bot's switch keeps only the services this app knows", () => {
    assert.deepEqual(
      parseBotAudioTools({
        services: {
          elevenlabs: { enabled: true, allowed: false },
          later: { enabled: true, allowed: true },
        },
      }),
      { elevenlabs: { enabled: true, allowed: false } },
    )
    assert.equal(parseBotAudioTools({}), null)
  })
})

describe('the card', () => {
  test('reads as connect, off or on', () => {
    assert.equal(audioServiceState({ ...AUDIO_CHOICE_OFF, enabled: true }, false), 'connect')
    assert.equal(audioServiceState(AUDIO_CHOICE_OFF, true), 'off')
    assert.equal(audioServiceState({ ...AUDIO_CHOICE_OFF, enabled: true }, true), 'on')
  })

  test('tools go on and off in the offer order', () => {
    const none = { ...AUDIO_CHOICE_OFF, tools: [] }
    const two = withTool(withTool(none, 'clean_audio', true), 'speech', true)

    assert.deepEqual(two.tools, ['speech', 'clean_audio'])
    assert.deepEqual(chosenTools(parseAudioToolsOffer(offer)!, withTool(two, 'speech', false)), [
      'clean_audio',
    ])
  })

  test('all or some starts from no Bot named, and picking keeps the other teams', () => {
    const some = { ...AUDIO_CHOICE_OFF, bots: { mode: 'some' as const, ids: ['far'] } }

    assert.deepEqual(withPicked(withPicked(some, 'b1', true), 'far', true).bots, {
      mode: 'some',
      ids: ['b1', 'far'],
    })
    assert.deepEqual(withPicked(some, 'far', false).bots, { mode: 'some', ids: [] })
    assert.deepEqual(withMode(some, 'all').bots, { mode: 'all', except: [] })
    assert.equal(withPicked(withMode(some, 'all'), 'b1', true).bots.mode, 'all')
  })
})
