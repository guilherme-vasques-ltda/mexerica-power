import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect, useState } from 'react'

import { atlasError } from '../../../api/errors'

import type { UserInfo } from '../../../types'

const dom = new Window({ url: 'http://localhost/' })

let said = ''
let heard: string[] = []
let failure: Error | null = null
let hold: Promise<void> | null = null
let stopped: AbortSignal | undefined
let live = 0

class FakeRecorder {
  static readonly isTypeSupported = () => true
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob([said]) })
    this.onstop?.()
  }
}

Object.defineProperty(dom.navigator, 'mediaDevices', {
  value: {
    getUserMedia: async () => {
      live += 1

      return {
        getTracks: () => [
          {
            stop: () => {
              live -= 1
            },
          },
        ],
      }
    },
  },
})
Object.defineProperty(dom, 'matchMedia', {
  value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  MediaRecorder: FakeRecorder,
  AudioContext: undefined,
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
mock.module('../../../lib/analytics', () => ({ trackError: () => {} }))
mock.module('../../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../../../mexerica/voice/use-dictation-transcriber', () => ({
  useOwnKeyDictation: () => async () => true,
  usePersonalDictation: () => ({ offered: false, held: async () => null }),
  useDictationTranscriber: () => transcribe,
}))
const transcribe = async (
  _team: string,
  file: { bytes: Uint8Array },
  _prompt: string,
  _discarded: () => boolean,
  signal: AbortSignal,
) => {
  const text = new TextDecoder().decode(file.bytes)

  heard.push(text)
  stopped = signal
  if (failure) throw failure
  await hold

  return { text, language: 'en' }
}

const { createRoot } = await import('react-dom/client')
const { ToastProvider } = await import('../../ui/ToastProvider')
const { toastManager } = await import('../../ui/toast')
const { AnswerField } = await import('./AnswerField')
const { useVoiceDictation } = await import('./useVoiceDictation')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')

const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot>
let sent: string[]
// What the test drives: the field's text, and the hook of the other caller.
const probe: { typed?: (text: string) => void; voice?: ReturnType<typeof useVoiceDictation> } = {}

function Card({ teamId }: { teamId: string }) {
  const [text, setText] = useState('')

  useEffect(() => {
    probe.typed = setText
  })

  return (
    <AnswerField
      text={text}
      onText={setText}
      onSend={(answer) => sent.push(answer)}
      onClose={() => {}}
      voiceTeamId={teamId}
    />
  )
}

/** Another caller of the hook, as Skyberga's: it did not ask for the retry. */
function Other() {
  const voice = useVoiceDictation({
    teamId: 't1',
    onText: (text, { send }) => sent.push(`${text}${send ? ' (send)' : ''}`),
  })

  useEffect(() => {
    probe.voice = voice
  })

  return null
}

type Shown = { what?: 'card' | 'other' | null; card?: string; teamId?: string; user?: string }

const show = ({ what = 'card', card = 'q1', teamId = 't1', user = 'ana' }: Shown = {}) =>
  act(async () =>
    root.render(
      <CurrentUserContext.Provider value={{ id: user } as UserInfo}>
        <ToastProvider>
          {what === 'card' ? (
            <Card key={card} teamId={teamId} />
          ) : what === 'other' ? (
            <Other />
          ) : null}
        </ToastProvider>
      </CurrentUserContext.Provider>,
    ),
  )
const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 20))
  })
const named = (name: string) =>
  [...dom.document.querySelectorAll('button')].filter(
    (button) => button.textContent === name || button.getAttribute('aria-label') === name,
  )
const press = async (...buttons: { click: () => void }[]) => {
  await act(async () => {
    for (const button of buttons) button.click()
  })
  await settle()
}
const answer = () => dom.document.querySelector('input')?.value
const page = () => dom.document.body.textContent

/** Records and presses ↑, which sends the answer as soon as the text is in. */
async function dictate(words: string) {
  await press(named('Voice input')[0]!)
  said = words
  await press(named('Stop and send')[0]!)
}

/** The clock passes the longest dictation while nobody stops it. */
async function leaveOn(words: string, start: () => Promise<void>) {
  await start()
  said = words
  const now = Date.now

  Date.now = () => now() + 10 * 60 * 1000
  try {
    await act(async () => {
      await new Promise((done) => setTimeout(done, 600))
    })
  } finally {
    Date.now = now
  }
}

const retries = () => named('Try again')
const offline = () => new Error('fetch failed')
const refused = (code: string) =>
  atlasError({ message: 'Why it failed.', code: 'voice_to_text', details: code })

beforeEach(async () => {
  heard = []
  sent = []
  hold = null
  failure = offline()
  root = createRoot(container as unknown as HTMLElement)
  await show()
})
afterEach(async () => {
  await act(async () => toastManager.close())
  await act(async () => root.unmount())
})

test('with no connection the failure is said, and trying again only fills the field', async () => {
  await dictate('ship it on friday')
  assert.match(page(), /Voice input failed.*Check your connection and try again\./)
  // It fails once more: the recording is still there.
  await press(...retries())
  assert.equal(retries().length, 1)
  failure = null
  const [button] = retries()

  await press(button!, button!)
  assert.deepEqual(heard, ['ship it on friday', 'ship it on friday', 'ship it on friday'])
  assert.equal(answer(), 'ship it on friday')
  assert.deepEqual(sent, [])
  assert.equal(retries().length, 0)
  assert.doesNotMatch(page(), /Transcribing…/)
  assert.equal(live, 0)
})

test('what was typed meanwhile stays, and a second recording goes on', async () => {
  await dictate('first')
  await act(async () => probe.typed?.('typed'))
  failure = null
  await press(named('Voice input')[0]!)
  await press(...retries())
  assert.equal(named('Stop and send').length, 1)
  said = 'second'
  await press(named('Stop and insert text')[0]!)
  assert.equal(answer(), 'typed first second')
  assert.deepEqual(sent, [])
})

test('at the longest one the recording waits, and only a press sends it', async () => {
  failure = null
  const speak = () => press(named('Voice input')[0]!)

  await leaveOn('ten minutes', speak)
  assert.deepEqual(heard, [], 'nothing is uploaded unasked')
  assert.equal(live, 0, 'the microphone is off')
  assert.equal(named('Voice input').length, 1)
  assert.match(page(), /Dictation stopped.*Time limit reached/)
  await press(...named('Transcribe audio'))
  assert.deepEqual(heard, ['ten minutes'])
  assert.equal(answer(), 'ten minutes')
  assert.deepEqual(sent, [])

  // It goes with the field it was dictated in.
  await leaveOn('gone', speak)
  await show({ what: null })
  await settle()
  assert.equal(named('Transcribe audio').length, 0)
  assert.deepEqual(heard, ['ten minutes'])

  // The next one, stopped by hand, is sent at once as always.
  await show()
  await dictate('by hand')
  assert.deepEqual(sent, ['by hand'])

  // A caller that did not ask for the retry is asked first too.
  await show({ what: 'other' })
  await leaveOn('from another', () => act(async () => probe.voice?.start()))
  assert.equal(heard.includes('from another'), false)
  await press(...named('Transcribe audio'))
  assert.deepEqual(sent, ['by hand', 'from another'])
})

test('two recordings tried again together both land', async () => {
  await dictate('first')
  await dictate('second')
  assert.equal(retries().length, 2)
  failure = null
  const reply = Promise.withResolvers<void>()

  hold = reply.promise
  await press(...retries())
  await act(async () => reply.resolve())
  await settle()
  assert.deepEqual(answer()?.split(' ').sort(), ['first', 'second'])
})

for (const [change, next] of [
  ['the card closing', { what: null }],
  ['another card taking its place', { card: 'q2' }],
  ['another team', { teamId: 't2' }],
  ['another person', { user: 'bia' }],
] as const)
  test(`${change} drops the notice, the recording and a retry under way`, async () => {
    await dictate('gone')
    assert.equal(retries().length, 1)
    const [button] = retries()

    await show(next)
    await settle()
    assert.equal(retries().length, 0)
    await press(button!)
    assert.deepEqual(heard, ['gone'])

    await show()
    await dictate('slow')
    failure = null
    const reply = Promise.withResolvers<void>()

    hold = reply.promise
    await press(...retries())
    assert.match(page(), /Transcribing…/)
    await show(next)
    await settle()
    assert.equal(stopped?.aborted, true)
    assert.doesNotMatch(page(), /Transcribing…/)
    reply.resolve()
    await settle()
    assert.ok(!answer())
    assert.deepEqual(sent, [])

    // It fails only after the change: nothing to press either.
    await show()
    failure = null
    const late = Promise.withResolvers<void>()

    hold = late.promise
    await dictate('late')
    await show(next)
    late.reject(offline())
    await settle()
    assert.equal(retries().length, 0)
  })

test('a failure that would only repeat is said without a retry', async () => {
  for (const code of ['voice_key_missing', 'recording_too_large', 'voice_audio_invalid']) {
    failure = refused(code)
    await dictate('no use')
    assert.match(page(), /Voice input failed.*Why it failed\./)
    assert.equal(retries().length, 0, code)
    await act(async () => toastManager.close())
  }
  failure = refused('voice_provider_timeout')
  await dictate('of use')
  assert.equal(retries().length, 1)
})

test('a caller that did not ask for it gets no retry, and no notice of a lost connection', async () => {
  await show({ what: 'other' })
  const fail = async (err: Error) => {
    failure = err
    await act(async () => probe.voice?.start())
    await act(async () => probe.voice?.stop({ send: true }))
    await settle()
  }

  await fail(offline())
  assert.doesNotMatch(page(), /Voice input failed/)
  await fail(refused('voice_offline'))
  assert.match(page(), /Voice input failed/)
  assert.equal(retries().length, 0)
})

test('the recording is let go when the notice or the card closes, or trying again works', async () => {
  const NativeBlob = globalThis.Blob
  const audio: WeakRef<Blob>[] = []

  globalThis.Blob = class extends NativeBlob {
    constructor(...args: ConstructorParameters<typeof Blob>) {
      super(...args)
      audio.push(new WeakRef(this))
    }
  }
  const kept = async () => {
    for (let i = 0; i < 5; i += 1) {
      await settle()
      Bun.gc(true)
    }

    return audio.filter((blob) => blob.deref()).length
  }

  try {
    await dictate('closed')
    assert.ok((await kept()) > 0)
    await press(...named('Dismiss'))
    assert.equal(await kept(), 0)
    failure = refused('voice_key_missing')
    await dictate('no use')
    assert.equal(await kept(), 0)
    failure = offline()
    await dictate('answered')
    assert.ok((await kept()) > 0)
    await show({ card: 'q2' })
    assert.equal(await kept(), 0)
    await dictate('again')
    failure = null
    await press(...retries())
    assert.equal(answer(), 'again')
    assert.equal(await kept(), 0)
  } finally {
    globalThis.Blob = NativeBlob
  }
})
