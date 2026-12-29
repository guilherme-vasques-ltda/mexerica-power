// The audio tools block and a Bot's switch as they render for each answer, with made-up data only.
import assert from 'node:assert/strict'

import { afterEach, describe, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const stored = new Map([['nuphos.locale', 'en']])

Object.assign(globalThis, {
  window: Object.assign(new Window(), {
    api: new Proxy(
      { apiUrlSync: () => 'https://voice.example.test' },
      { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
    ),
  }),
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  },
})
const { queryClient } = await import('../../../lib/query/client')
const { queryKeys } = await import('../../../lib/query/keys')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { voiceKey } = await import('../use-voice')
const { AudioToolsBlock } = await import('./AudioToolsBlock')
const { BotAudioToolsSection } = await import('../BotAudioToolsSection')

const USER = 'user-1'
const TEAM = 'team-1'
const BOT = 'bot-1'
const offer = {
  services: ['elevenlabs' as const],
  tools: ['speech', 'sound_effects', 'clean_audio'] as (
    'speech' | 'sound_effects' | 'clean_audio'
  )[],
  dailyLimit: 20,
}
const key = { provider: 'elevenlabs' as const, last4: 'k9q2', status: 'ok' as const, checkedAt: '' }
const choice = {
  enabled: true,
  tools: ['speech', 'clean_audio'],
  skill: true,
  bots: { mode: 'all', except: [] },
}

function block(
  saved: object | null,
  keys = [key],
  withOffer: typeof offer | null = offer,
  canConnect = true,
) {
  queryClient.setQueryData([...voiceKey(USER), 'audio-tools', 'elevenlabs'], saved)
  queryClient.setQueryDefaults(queryKeys.agentSessions(TEAM), { staleTime: Infinity })
  queryClient.setQueryData(queryKeys.agentSessions(TEAM), [
    { sessionId: BOT, title: 'Support Bot', avatar: 'a', isOwner: true },
    { sessionId: 'other', title: 'Someone else’s Bot', avatar: 'a', isOwner: false },
  ])

  return renderToStaticMarkup(
    createElement(AudioToolsBlock, {
      userId: USER,
      teamId: TEAM,
      offer: withOffer ?? undefined,
      keys,
      onConnectElevenLabs: canConnect ? () => {} : undefined,
    }),
  )
}

const switchOf = (html: string, label: string) =>
  new RegExp(`aria-checked="(true|false)" aria-label="${label}"( disabled="")?`).exec(html)

afterEach(() => queryClient.clear())

describe('the audio tools block', () => {
  test('a server without the offer keeps it coming soon, with nothing to switch on', () => {
    const html = block(choice, [key], null)

    assert.match(html, /Coming soon/)
    assert.doesNotMatch(html, /role="switch"/)
  })

  test('with no key the service asks to be connected and cannot be turned on', () => {
    const html = block({ ...choice, enabled: false }, [])

    assert.match(html, /Not connected/)
    assert.match(html, /Connect ElevenLabs/)
    assert.equal(switchOf(html, 'Use ElevenLabs with Agents')?.[2], ' disabled=""')
  })

  test('without permission to connect, it offers no shortcut', () => {
    const html = block({ ...choice, enabled: false }, [], offer, false)

    assert.match(html, /Not available/)
    assert.doesNotMatch(html, /Connect ElevenLabs|Add connection/)
  })

  test('off, it says so and shows no tools', () => {
    const html = block({ ...choice, enabled: false })

    assert.match(html, /Off/)
    assert.doesNotMatch(html, /Connect ElevenLabs/)
    assert.equal(switchOf(html, 'Use ElevenLabs with Agents')?.[1], 'false')
    assert.doesNotMatch(html, /Sound effects/)
  })

  test('active for every Bot: each tool, the guide and the spending line, with no price', () => {
    const html = block(choice)

    assert.match(html, /Active/)
    assert.match(html, /2 tools · every Agent/)
    assert.equal(switchOf(html, 'Make speech audio')?.[1], 'true')
    assert.equal(switchOf(html, 'Sound effects')?.[1], 'false')
    assert.equal(switchOf(html, 'How to use ElevenLabs')?.[1], 'true')
    assert.match(html, /up to 20 uses per Agent each day/)
    assert.doesNotMatch(html, /voice_speech|sound_effects|US\$|\$\d/)
  })

  test("some: the person's own Bots to pick, and a warning while none is picked", () => {
    const html = block({ ...choice, bots: { mode: 'some', ids: [] } })

    assert.match(html, /aria-pressed="false"[^>]*>Support Bot/)
    assert.doesNotMatch(html, /Someone else/)
    assert.match(html, /No Agent picked/)
    assert.doesNotMatch(block({ ...choice, bots: { mode: 'some', ids: [BOT] } }), /No Agent picked/)
  })
})

function bot(view: object | null, owned = true, withOffer = true) {
  queryClient.setQueryData([...voiceKey(USER), 'capabilities'], {
    version: 1,
    call: [],
    keys: ['elevenlabs'],
    realtime: [],
    tts: [],
    stt: [],
    speechVoices: [],
    limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
    ...(withOffer ? { audioTools: offer } : {}),
  })
  queryClient.setQueryData([...voiceKey(USER), 'audio-tools', 'bot', TEAM, BOT], view)

  return renderToStaticMarkup(
    createElement(
      CurrentUserContext.Provider,
      { value: { id: USER } as never },
      createElement(BotAudioToolsSection, { teamId: TEAM, bot: BOT, owned }),
    ),
  )
}

describe("a Bot's audio tools", () => {
  test('its maker sees yes or no per service', () => {
    const html = bot({ elevenlabs: { enabled: true, allowed: true } })

    assert.match(html, /This Agent can use it/)
    assert.equal(switchOf(html, 'ElevenLabs for this Agent')?.[1], 'true')
  })

  test('a service turned off points to the Voice screen', () => {
    const html = bot({ elevenlabs: { enabled: false, allowed: false } })

    assert.match(html, /Turned off in Settings &gt; Voice/)
    assert.match(html, /Open Voice/)
    assert.doesNotMatch(html, /role="switch"/)
  })

  test('nothing for someone else, without the offer or without an answer', () => {
    assert.equal(bot({ elevenlabs: { enabled: true, allowed: true } }, false), '')
    assert.equal(bot({ elevenlabs: { enabled: true, allowed: true } }, true, false), '')
    assert.equal(bot(null), '')
  })
})
