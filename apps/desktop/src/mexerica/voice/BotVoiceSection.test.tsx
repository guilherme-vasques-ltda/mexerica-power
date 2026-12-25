// A Bot's Voice block and badge as they render, with made-up Bots and keys only.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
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
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { voiceKey } = await import('./use-voice')
const { BotVoiceSection } = await import('./BotVoiceSection')
const { BotVoiceBadge } = await import('./BotVoiceBadge')

const USER = 'user-1'
const TEAM = 'team-1'
const BOT = 'bot-1'
const offer = {
  version: 1,
  call: [],
  keys: ['openai', 'google'],
  realtime: [],
  tts: ['openai'],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
  relay: {
    protocol: 1,
    providers: ['google'],
    audio: ['pcm16'],
    maxCallSeconds: 1800,
    silenceChoices: [60],
  },
  botVoice: 1,
}

function show(voice: object | null, view: object | null, owned = true) {
  queryClient.setQueryData([...voiceKey(USER), 'capabilities', TEAM], voice)
  queryClient.setQueryData([...voiceKey(USER), 'keys'], [])
  queryClient.setQueryData([...voiceKey(USER), 'bots', TEAM, BOT], view)

  return renderToStaticMarkup(
    createElement(
      CurrentUserContext.Provider,
      { value: { id: USER } as never },
      createElement(BotVoiceSection, { teamId: TEAM, bot: BOT, owned }),
    ),
  )
}

afterEach(() => queryClient.clear())

test('the block shows the switch, the account default and the badge for a Bot that speaks', () => {
  const html = show(offer, { voice: { mode: 'default', speaks: true }, badge: 'live' })

  for (const words of [
    'This Bot can speak',
    'Which voice',
    'Account default',
    'Reads aloud and takes calls',
  ])
    assert.ok(html.includes(words), words)
  assert.ok(!html.includes('Reads replies with'))
})

test("a Bot's own voice shows what reads its replies and the live conversation switch", () => {
  const html = show(offer, {
    voice: {
      mode: 'custom',
      speaks: true,
      readAloud: { provider: 'device' },
      live: { enabled: false },
    },
    badge: 'read-aloud',
  })

  for (const words of [
    'Reads replies with',
    'This computer',
    'Takes calls (costs more)',
    'Reads aloud, no calls',
  ])
    assert.ok(html.includes(words), words)
})

test('the block says whose key a reply read aloud or a call uses today', () => {
  const html = show(offer, { voice: { mode: 'default', speaks: true }, badge: 'live' })

  assert.ok(html.includes('Who pays: whoever listens or calls uses their own voice key.'))
  assert.ok(!html.includes('whoever made the Bot'))
})

test('who answers the call lists only the providers the server offers for calls', () => {
  const html = show(
    { ...offer, relay: { ...offer.relay, providers: ['openai'] } },
    {
      voice: {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'device' },
        live: { enabled: true, provider: 'google', voice: 'Puck' },
      },
      badge: 'read-aloud',
    },
  )

  assert.ok(html.includes('Who answers the call'))
  assert.ok(html.includes('OpenAI'))
  assert.ok(!html.includes('Google'))
})

test("a Bot reading with the maker's own voice shows its name, a preview and what it means", () => {
  const voice = 'AccountVoice0001'

  queryClient.setQueryData([...voiceKey(USER), 'speech-voices'], {
    elevenlabs: {
      models: ['eleven_v4_turbo', 'eleven_v4'],
      voices: [voice],
      labels: { [voice]: 'Rachel' },
      chosen: { model: 'eleven_v4_turbo', voice },
    },
  })
  const html = show(
    { ...offer, tts: ['google', 'elevenlabs'], speechVoices: ['google', 'elevenlabs'] },
    {
      voice: {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'elevenlabs', model: 'eleven_v4_turbo', voice },
        live: { enabled: false },
      },
      badge: 'read-aloud',
    },
  )

  for (const words of [
    'ElevenLabs',
    'Rachel',
    'Listen to a preview',
    'This voice is made by AI. The text of each reply you listen to is sent to ElevenLabs, using your key.',
  ])
    assert.ok(html.includes(words), words)
  assert.ok(!html.includes(`>${voice}<`))
})

test('a Bot that does not speak shows only the switch and the badge', () => {
  const html = show(offer, { voice: { mode: 'default', speaks: false }, badge: 'none' })

  assert.ok(html.includes('No voice'))
  assert.ok(!html.includes('Which voice'))
})

test('nothing shows on an older server, for a Bot that is not yours, or before the answer', () => {
  const { botVoice: _, ...older } = offer
  const view = { voice: { mode: 'default', speaks: true }, badge: 'live' }

  assert.equal(show(older, view), '')
  assert.equal(show(offer, view, false), '')
  assert.equal(show(offer, null), '')
})

test('team voice areas replace the legacy settings with a link to the authoritative editor', () => {
  const modern = {
    ...offer,
    botVoiceAreas: { version: 1, maxBots: 50, tuning: { readAloud: [], live: [] } },
  }
  const legacy = { voice: { mode: 'default', speaks: false }, badge: 'none' }

  for (const view of [null, legacy]) {
    const html = show(modern, view)

    assert.ok(html.includes('In Settings &gt; Voice, select this Bot'))
    assert.ok(html.includes('Open Voice'))
    assert.doesNotMatch(html, /No voice|This Bot can speak|Who pays|role="switch"/)
  }
  assert.equal(show(modern, legacy, false), '')
})

test('each badge says in a few words what the Bot can do', () => {
  const text = (badge: 'live' | 'read-aloud' | 'none') =>
    renderToStaticMarkup(createElement(BotVoiceBadge, { badge }))

  assert.ok(text('live').includes('Reads aloud and takes calls'))
  assert.ok(text('read-aloud').includes('Reads aloud, no calls'))
  assert.ok(text('none').includes('No voice'))
})

test('the block tells reading aloud apart from calling, and each control says what it does', () => {
  const html = show(offer, { voice: { mode: 'default', speaks: true }, badge: 'read-aloud' })

  for (const words of [
    'Read aloud: you hear a reply the Bot already wrote.',
    'Call: you talk to the Bot and it answers out loud, like a phone call.',
    'Lets people hear its replies.',
    'Uses the voice and calls you chose in Settings &gt; Voice.',
  ])
    assert.ok(html.includes(words), words)
})

test('which voice keeps its text on top and its choice under it, in the full width', () => {
  for (const voice of [
    { mode: 'default', speaks: true },
    {
      mode: 'custom',
      speaks: true,
      readAloud: { provider: 'device' },
      live: { enabled: false },
    },
  ]) {
    const page = new Window().document

    page.body.innerHTML = show(offer, { voice, badge: 'read-aloud' })
    const trigger = page.querySelector('[role="combobox"][aria-label="Which voice"]')
    const field = trigger?.parentElement
    const text = field?.parentElement?.previousElementSibling

    assert.ok(field?.classList.contains('w-full'))
    assert.ok(text?.textContent?.startsWith('Which voice'))
    assert.equal(text?.querySelector('[role="combobox"]'), null)
  }
})

test('each row lets its control drop under the label when the panel is narrow', () => {
  const html = show(offer, {
    voice: {
      mode: 'custom',
      speaks: true,
      readAloud: { provider: 'device' },
      live: { enabled: true, provider: 'google' },
    },
    badge: 'live',
  })
  const rows = html.match(/class="flex flex-wrap items-center justify-between[^"]*"/g) ?? []

  assert.ok(rows.length >= 5, String(rows.length))
  assert.ok(!html.includes('class="flex items-center justify-between gap-4"'))
})
