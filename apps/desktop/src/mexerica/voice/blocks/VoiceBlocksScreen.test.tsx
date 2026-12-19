// Settings > Voice as it renders for each offer a server may send, with made-up keys only.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Reads not set below never answer: the screen renders what it was given.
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
const { voiceKey } = await import('../use-voice')
const { VoiceSettingsSection } = await import('../VoiceSettingsSection')

const USER = 'user-1'
const at = (...rest: string[]) => [...voiceKey(USER), ...rest]
const offer = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: ['openai', 'google', 'xai'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const relay = {
  protocol: 1,
  providers: ['openai', 'google'],
  audio: ['pcm16'],
  maxCallSeconds: 1800,
  silenceChoices: [30, 60],
  geminiTerms: 1,
}
const key = (provider: string) => ({ provider, last4: 'f1x7', status: 'ok', checkedAt: null })
const BLOCKS = [
  'Dictation (microphone)',
  'Bot voice (read aloud)',
  'Live conversation',
  'Transcribe audio and video',
  'Audio tools for Bots',
  'Connected accounts',
]

function show(voice: object | null, keys: object[] = []) {
  queryClient.setQueryData(at('capabilities'), voice)
  queryClient.setQueryData(at('keys'), keys)

  return renderToStaticMarkup(createElement(VoiceSettingsSection, { userId: USER }))
}

const order = (html: string, words: string[]) => words.map((word) => html.indexOf(word))

afterEach(() => queryClient.clear())

test('a server that announces the screen in blocks shows the five blocks and the accounts, in order', () => {
  const html = show({ ...offer, settingsV2: true })
  const places = order(html, BLOCKS)

  assert.ok(
    places.every((place) => place >= 0),
    html,
  )
  assert.deepEqual(
    places,
    [...places].sort((a, b) => a - b),
  )
  assert.ok(!html.includes('Engine'), html)
})

test('a server before it, or with its switch off, keeps the earlier screen', () => {
  for (const html of [show(offer), show({ ...offer, settingsV2: false })]) {
    assert.ok(html.includes('Engine'), html)
    for (const title of BLOCKS) assert.ok(!html.includes(title), title)
  }
})

test('a server without voice shows no block', () => {
  const html = show(null)

  for (const title of BLOCKS) assert.ok(!html.includes(title), title)
})

test('with no key, every block works by default and says what is still to connect', () => {
  const html = show({ ...offer, settingsV2: true })

  assert.ok(html.includes('Standard dictation'), html)
  assert.ok(html.includes('Included'), html)
  assert.ok(html.includes('This computer’s voice'), html)
  assert.ok(html.includes('Free'), html)
  assert.ok(html.includes('Needs connecting'), html)
  assert.ok(!html.includes('Paid to the provider, with your key'), html)
  assert.ok(html.includes('Live conversation is not available on this server right now.'), html)
  assert.ok(html.includes('Coming soon'), html)
  assert.ok(html.includes('No key'), html)
})

test('a working key is marked as paid with it, and its account lists every block it serves', () => {
  const html = show({ ...offer, settingsV2: true, relay }, [key('openai')])

  assert.ok(html.includes('Paid to the provider, with your key'), html)
  assert.ok(html.includes('Key ending in f1x7'), html)
  assert.ok(html.includes('Used for: Dictation, Live conversation'), html)
  assert.ok(html.includes('Who answers the call'), html)
  assert.ok(html.includes('costs more'), html)
  assert.ok(!html.includes('not available on this server right now'), html)
})

test('a server that offers no provider still shows the blocks with what works without one', () => {
  const html = show({ ...offer, settingsV2: true, stt: [], tts: [], keys: [] })

  assert.ok(html.includes('Dictation (microphone)'), html)
  assert.ok(html.includes('Standard dictation'), html)
  assert.ok(html.includes('This computer’s voice'), html)
  assert.ok(html.includes('Live conversation is not available on this server right now.'), html)
  assert.ok(!html.includes('Needs connecting'), html)
  assert.ok(!html.includes('Connected accounts'), html)
})

test('the transcription block says when it is not offered, and the 7 days when it is', () => {
  let html = show({ ...offer, settingsV2: true })

  assert.ok(html.includes('Transcribing audio and video is not available on this server.'), html)
  queryClient.setQueryData(at('transcription', 'capabilities'), {
    version: 1,
    personalKey: true,
    managed: false,
    overage: false,
  })
  queryClient.setQueryData(at('transcription', 'keys'), [])
  html = renderToStaticMarkup(createElement(VoiceSettingsSection, { userId: USER }))
  assert.ok(html.includes('Mamute keeps the audio and the text for 7 days'), html)
  assert.ok(html.includes('Used for: Transcribe audio and video'), html)
  assert.equal(html.split('Mamute access key').length, 2, html)
})

test('Deepgram gets its own account row where the server offers it or a key of it is saved', () => {
  show({ ...offer, settingsV2: true })
  queryClient.setQueryData(at('transcription', 'capabilities'), {
    version: 1,
    personalKey: true,
    managed: false,
    overage: false,
    choice: { providers: ['mamute', 'deepgram'], sources: ['whatsapp', 'files', 'meetings'] },
  })
  queryClient.setQueryData(at('transcription', 'keys'), [key('deepgram')])
  let html = renderToStaticMarkup(createElement(VoiceSettingsSection, { userId: USER }))

  assert.equal(html.split('Used for: Transcribe audio and video').length, 3, html)
  assert.ok(html.includes('Get a Deepgram key'), html)
  assert.ok(html.includes('f1x7'), html)

  queryClient.setQueryData(at('transcription', 'capabilities'), {
    version: 1,
    personalKey: true,
    managed: false,
    overage: false,
  })
  html = renderToStaticMarkup(createElement(VoiceSettingsSection, { userId: USER }))
  assert.ok(html.includes('Deepgram'), 'a saved key stays removable')
  queryClient.setQueryData(at('transcription', 'keys'), [])
  html = renderToStaticMarkup(createElement(VoiceSettingsSection, { userId: USER }))
  assert.ok(!html.includes('Deepgram'), html)
})

test('no visible word of jargon on the new screen', () => {
  const html = show({ ...offer, settingsV2: true, relay }, [key('google')])

  for (const word of ['Engine', 'relay', 'STT', 'TTS', 'US$']) assert.ok(!html.includes(word), word)
})

test("the Bots' voices row shows only where the server keeps a voice per Bot", () => {
  assert.ok(!show({ ...offer, settingsV2: true }).includes('Bots&#x27; voices'))
  assert.ok(show({ ...offer, settingsV2: true, botVoice: 1 }).includes('Bots&#x27; voices'))
})
