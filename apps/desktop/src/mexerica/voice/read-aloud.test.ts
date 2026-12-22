import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  localVoice,
  readAloud,
  readAloudVoice,
  speakableText,
  speechChunks,
  stopReading,
} from './read-aloud.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'

const voice: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: ['openai', 'google'],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const key = (provider: VoiceKey['provider'], status: VoiceKey['status'] = 'ok'): VoiceKey => ({
  provider,
  last4: 'WXYZ',
  status,
  checkedAt: '2026-12-05T12:00:00.000Z',
})

test('a saved provider the server stops offering, as OpenAI from 6 January 2027, reads with this computer', () => {
  const ended = { ...voice, tts: voice.tts.filter((provider) => provider !== 'openai') }

  assert.equal(readAloudVoice('openai', voice, [key('openai')]), 'openai')
  assert.equal(readAloudVoice('openai', ended, [key('openai')]), 'device')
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

test('code fenced with tildes, longer fences or left open is never heard', () => {
  assert.equal(speakableText('~~~sh\necho oi\n~~~'), '')
  assert.equal(speakableText('Antes\n````md\n```\ndentro\n```\n````\nDepois'), 'Antes\nDepois')
  assert.equal(speakableText('Veja:\n```ts\nconst a = 1'), 'Veja:')
  assert.equal(speakableText('    const x = 1;'), '')
  assert.equal(speakableText('Texto\n\n    código\n\nDepois'), 'Texto\nDepois')
  assert.equal(speakableText('> ~~~sh\n> echo oi\n> ~~~'), '')
})

test('a lone tilde is kept, and only the marks of a pair are dropped', () => {
  assert.equal(
    speakableText('Copiei ~/a e~/b, de ~3 GB a~5 GB.'),
    'Copiei ~/a e~/b, de ~3 GB a~5 GB.',
  )
  assert.equal(speakableText('**~3 GB** e ~~antigo~~, **~~fim~~**'), '~3 GB e antigo, fim')
})

test('a fence closes only on a line of its own kind, and a lone fence line stays text', () => {
  assert.equal(speakableText('A\n```\nx\n~~~\ny\n```\nB'), 'A\nB')
  assert.equal(speakableText('A\n   ```\nx\n   ```  \nB'), 'A\nB')
  assert.equal(speakableText('A\n```ts\nx\n```js\nB'), 'A')
  assert.equal(speakableText('Fim\n```'), 'Fim\n`')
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

let lastAudio: FakeAudio | null = null

class FakeAudio {
  onended: (() => void) | null = null
  onpause: (() => void) | null = null
  onerror: (() => void) | null = null
  paused = false
  ended = false

  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the test pauses the audio the reader made
    lastAudio = this
  }

  play() {
    return Promise.resolve()
  }

  pause() {
    if (this.paused) return
    this.paused = true
    this.onpause?.()
  }

  finish() {
    this.ended = true
    this.pause()
    this.onended?.()
  }
}

function fakeWindow() {
  const asked: string[] = []
  const choices: unknown[] = []
  const stopped: string[] = []
  const pending: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = []
  const audio = { type: 'audio/mpeg', audio: new Uint8Array(1) }

  Object.assign(globalThis, {
    Audio: FakeAudio,
    window: {
      api: {
        mexericaSpeak: (request: string, _provider: string, _text: string, choice?: unknown) => {
          asked.push(request)
          choices.push(choice)

          return new Promise((resolve, reject) => pending.push({ resolve, reject }))
        },
        mexericaReadingStarted: () => Promise.resolve(),
        onMexericaStopReading: () => () => undefined,
        mexericaStopSpeaking: (request: string) => {
          stopped.push(request)
          pending.at(-1)?.reject(new Error('aborted'))

          return Promise.resolve()
        },
      },
    },
  })
  URL.createObjectURL = () => 'blob:voice'
  URL.revokeObjectURL = () => undefined

  return { asked, choices, stopped, answer: () => pending.at(-1)?.resolve(audio) }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const long = Array.from(
  { length: 100 },
  () => 'This sentence is about one hundred characters long, more or less, give or take.',
).join(' ')

test('a pause from outside ends the reading and never asks for the next part', async () => {
  const fake = fakeWindow()
  const reading = readAloud('reply', long, 'openai')

  await tick()
  fake.answer()
  await tick()
  lastAudio?.pause()
  await reading
  assert.equal(fake.asked.length, 1)
})

test('a preview reads with the choice it shows, and a reply with the saved one', async () => {
  const fake = fakeWindow()
  const preview = readAloud('preview', 'Oi', 'xai', { model: null, voice: 'leo' })

  await tick()
  stopReading()
  await preview
  const reply = readAloud('reply', 'Oi', 'xai')

  await tick()
  stopReading()
  await reply
  assert.deepEqual(fake.choices, [{ model: null, voice: 'leo' }, undefined])
})

test('stop while the audio is being made cancels that request', async () => {
  const fake = fakeWindow()
  const reading = readAloud('reply', long, 'openai')

  await tick()
  stopReading()
  await reading
  assert.deepEqual(fake.stopped, fake.asked)
  assert.equal(fake.asked.length, 1)
})

test('a part that plays to its end moves on to the next one', async () => {
  const fake = fakeWindow()
  const reading = readAloud('reply', long, 'openai')

  assert.ok(speechChunks(speakableText(long)).length >= 2)
  await tick()
  fake.answer()
  await tick()
  lastAudio?.finish()
  await tick()
  assert.equal(fake.asked.length, 2)
  stopReading()
  await reading
})

test('the computer voice interrupted from outside ends the reading', async () => {
  const spoken: { onerror: ((event: { error: string }) => void) | null }[] = []

  Object.assign(globalThis, {
    SpeechSynthesisUtterance: class {
      onend: (() => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
    },
    window: {
      api: {
        mexericaReadingStarted: () => Promise.resolve(),
        onMexericaStopReading: () => () => undefined,
      },
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', localService: true, default: true }],
        speak: (utterance: (typeof spoken)[number]) => spoken.push(utterance),
        cancel: () => undefined,
      },
    },
  })
  const reading = readAloud('reply', long, 'device')

  await tick()
  spoken[0]?.onerror?.({ error: 'interrupted' })
  await reading
  assert.equal(spoken.length, 1)
})

test('a reply the server stopped reading with goes on with this computer, from the refused part', async () => {
  const sent: string[] = []
  const heard: string[] = []
  let withdrawn = 0

  Object.assign(globalThis, {
    SpeechSynthesisUtterance: class {
      onend: (() => void) | null = null
      onerror: ((event: { error: string }) => void) | null = null
      text: string
      constructor(text: string) {
        this.text = text
      }
    },
    window: {
      api: {
        mexericaSpeak: (_request: string, provider: string) => {
          sent.push(provider)

          return Promise.reject(
            new Error(
              `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Voice is not available on this server', code: 'not_found' })}`,
            ),
          )
        },
        mexericaReadingStarted: () => Promise.resolve(),
        onMexericaStopReading: () => () => undefined,
        mexericaStopSpeaking: () => Promise.resolve(),
      },
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', localService: true, default: true }],
        speak: (utterance: { text: string; onend: (() => void) | null }) => {
          heard.push(utterance.text)
          setTimeout(() => utterance.onend?.(), 0)
        },
        cancel: () => undefined,
      },
    },
  })
  const chunks = speechChunks(speakableText(long))

  await readAloud('reply', long, 'openai', undefined, () => withdrawn++)
  assert.deepEqual(sent, ['openai'])
  assert.deepEqual(heard, chunks)
  assert.equal(withdrawn, 1)
})

test('a preview the server refuses fails instead of playing another voice', async () => {
  const heard: string[] = []

  Object.assign(globalThis, {
    SpeechSynthesisUtterance: class {
      onend: (() => void) | null = null
      text: string
      constructor(text: string) {
        this.text = text
      }
    },
    window: {
      api: {
        mexericaSpeak: () =>
          Promise.reject(
            new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: 'not_found' })}`),
          ),
        mexericaReadingStarted: () => Promise.resolve(),
        onMexericaStopReading: () => () => undefined,
      },
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', localService: true, default: true }],
        speak: (utterance: { text: string; onend: (() => void) | null }) => {
          heard.push(utterance.text)
          setTimeout(() => utterance.onend?.(), 0)
        },
        cancel: () => undefined,
      },
    },
  })
  await assert.rejects(
    readAloud('preview', 'Oi', 'openai', { model: 'gpt-4o-mini-tts', voice: 'cedar' }),
    /"code":"not_found"/,
  )
  assert.deepEqual(heard, [])
})

test('a reply with nothing to hear leaves the current reading alone', async () => {
  const fake = fakeWindow()
  const reading = readAloud('reply', long, 'openai')

  await tick()
  await readAloud('code', '```\nconst a = 1\n```', 'openai')
  assert.deepEqual(fake.stopped, [])
  stopReading()
  await reading
})
