import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { atlasError } from '../../api/errors'

const dom = new Window({ url: 'http://localhost/' })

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

class FakeAudioContext {
  createAnalyser = () => ({ fftSize: 0, getByteTimeDomainData: () => {} })
  createMediaStreamSource = () => ({ connect: () => {} })
  close = async () => {}
}

let opened = 0
let live = 0
const claims: string[] = []
const saved: string[] = []

Object.defineProperty(dom.navigator, 'mediaDevices', {
  value: {
    getUserMedia: async () => {
      opened += 1
      live += 1

      const track = {
        readyState: 'live',
        stop: () => {
          live -= 1
          track.readyState = 'ended'
        },
      }

      return { getTracks: () => [track] }
    },
  },
})
Object.defineProperty(dom, 'api', {
  value: {
    globalDictationMic: async (action: string, kind: string) => {
      claims.push(`${action} ${kind}`)

      return { ok: true }
    },
    savePastedAttachments: async ({ files }: { files: { name: string }[] }) => {
      saved.push(...files.map((file) => file.name))

      return []
    },
  },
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
  AudioContext: FakeAudioContext,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
mock.module('../../lib/analytics', () => ({ trackError: () => {} }))

const { createRoot } = await import('react-dom/client')
const { ToastProvider } = await import('../../components/ui/ToastProvider')
const { toastManager } = await import('../../components/ui/toast')
const { claimComposerDrafts, loadComposerDraft, saveComposerDraft } =
  await import('../../components/agent/panel/composerDrafts')
const session = await import('./dictationSession')
const { rendererHasRestartActivity } = await import('../desktop-updates/restartActivity')

const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot>
let said = ''
let failure: Error | null
let heard: string[]
let teams: (string | undefined)[]
let user: string
let hold: Promise<void> | null
let signal: AbortSignal | undefined

const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 20))
  })
const page = () => dom.document.body.textContent
const offers = (label: string) =>
  [...dom.document.querySelectorAll('button')].filter((b) => b.textContent === label)
const retries = () => offers('Try again')
const waiting = () => offers('Transcribe audio')
const press = (buttons: { click: () => void }[]) =>
  act(async () => {
    for (const button of buttons) button.click()
    await new Promise((done) => setTimeout(done, 20))
  })

const start = (chat = 'a', supportsNativeAudio = false) =>
  session.startDictationSession({
    target: {
      ownerKey: chat,
      draftKey: `t1:${chat}`,
      label: `Chat ${chat}`,
      teamId: 't1',
      userId: 'ana',
      supportsNativeAudio,
    },
    canSubscribe: true,
    getCurrentUserId: () => user,
    transcribe: async (team, file, _prompt, _discarded, stop) => {
      const text = new TextDecoder().decode(file.bytes)

      teams.push(team)
      heard.push(text)
      signal = stop
      if (failure) throw failure
      await hold

      return { text, language: 'en' }
    },
  })

async function dictate(words: string, chat?: string) {
  await start(chat)
  said = words
  await act(async () => session.stopDictationSession({ send: true }))
  await settle()
}

/** A dictation nobody stops: the clock passes the longest one. */
async function leaveOn(words: string, chat?: string) {
  await start(chat)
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

beforeEach(async () => {
  dom.localStorage.clear()
  user = 'ana'
  claimComposerDrafts('ana')
  heard = []
  teams = []
  hold = null
  opened = 0
  claims.length = 0
  saved.length = 0
  failure = atlasError({ message: 'Could not reach the server.', code: 'voice_to_text' })
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ToastProvider>{null}</ToastProvider>))
})

afterEach(async () => {
  session.resetDictationSession()
  await act(async () => toastManager.close())
  await act(async () => root.unmount())
})

test('a failed dictation is sent again without speaking again, and never sent as a message', async () => {
  const inserted: string[] = []
  let sent = 0

  session.registerDictationPresenter('a', {
    draftKey: 't1:a',
    visible: true,
    insertText: (text) => inserted.push(text),
    send: () => {
      sent += 1
    },
  })
  await dictate('ten minutes')
  assert.equal(session.getDictationSessionSnapshot().phase, 'idle')
  assert.equal(retries().length, 1)

  // It fails once more: the recording is still there.
  await press(retries())
  assert.equal(retries().length, 1)
  failure = null
  await press(retries())
  assert.deepEqual(heard, ['ten minutes', 'ten minutes', 'ten minutes'])
  assert.deepEqual(inserted, ['ten minutes'])
  assert.equal(sent, 0)
  assert.equal(retries().length, 0)
})

test('at the longest one the recording waits, and only a press sends it', async () => {
  failure = null
  await leaveOn('ten minutes')
  assert.deepEqual(heard, [], 'nothing is uploaded unasked')
  assert.equal(session.getDictationSessionSnapshot().phase, 'idle')
  assert.equal(live, 0, 'the microphone is off')
  assert.match(page(), /Dictation stopped.*Time limit reached/)
  // Another chat reaches it too: each notice holds its own recording.
  await leaveOn('ten more', 'b')
  assert.equal(waiting().length, 2)

  const [button] = waiting()

  await press([button!, button!])
  assert.equal(heard.length, 1)
  await press(waiting())
  assert.equal(loadComposerDraft('t1:a')?.text, 'ten minutes')
  assert.equal(loadComposerDraft('t1:b')?.text, 'ten more')
  assert.equal(waiting().length, 0)
})

test('a waiting recording survives a lost connection and is let go when its notice closes', async () => {
  failure = new Error('fetch failed')
  await leaveOn('ten minutes')
  await press(waiting())
  assert.equal(retries().length, 1)
  failure = null
  await press(retries())
  assert.equal(loadComposerDraft('t1:a')?.text, 'ten minutes')

  await leaveOn('forgotten')
  await press([...dom.document.querySelectorAll<HTMLElement>('[aria-label="Dismiss"]')])
  assert.equal(waiting().length, 0)
  assert.deepEqual(heard, ['ten minutes', 'ten minutes'])
})

test('two failed dictations with the same reason are both kept', async () => {
  await dictate('first')
  await dictate('second')
  assert.equal(retries().length, 2)
  failure = null
  await press(retries())
  assert.deepEqual(loadComposerDraft('t1:a')?.text.split(' ').sort(), ['first', 'second'])
})

test('trying again during another recording disturbs neither', async () => {
  await dictate('from a', 'a')
  failure = null
  await start('b')
  await press(retries())
  assert.equal(session.getDictationSessionSnapshot().phase, 'recording')
  assert.equal(session.getDictationSessionSnapshot().target?.draftKey, 't1:b')
  said = 'from b'
  session.stopDictationSession()
  await settle()
  assert.equal(loadComposerDraft('t1:a')?.text, 'from a')
  assert.equal(loadComposerDraft('t1:b')?.text, 'from b')
  assert.deepEqual(teams, ['t1', 't1', 't1'])
})

test('a double click puts the text in once', async () => {
  await dictate('once')
  failure = null
  const [button] = retries()

  await press([button!, button!])
  assert.deepEqual(heard, ['once', 'once'])
  assert.equal(loadComposerDraft('t1:a')?.text, 'once')
})

test('a failure with no reason to show still keeps the recording', async () => {
  failure = new Error('fetch failed')
  await dictate('kept')
  assert.match(page(), /Voice input failed.*Check your connection and try again\./)
  assert.equal(retries().length, 1)
  failure = null
  await press(retries())
  assert.equal(loadComposerDraft('t1:a')?.text, 'kept')
})

test('the text of one account never lands in another', async () => {
  await dictate('private')
  failure = null
  user = 'bia'
  claimComposerDrafts('bia')
  await press(retries())
  assert.equal(loadComposerDraft('t1:a'), null)
  // A coded failure that arrives after the change shows nothing either.
  user = 'ana'
  hold = null
  await start()
  said = 'private'
  failure = atlasError({ message: 'Could not reach the server.', code: 'voice_to_text' })
  session.stopDictationSession()
  user = 'bia'
  await settle()
  assert.equal(retries().length, 0)
  // An account that left while the take was out leaves nothing to press.
  user = 'ana'
  failure = new Error("Error invoking remote method 'x': AccountChangedError: gone")
  await dictate('private')
  assert.equal(retries().length, 0)
})

test('trying again leaves the microphone, a meeting and the disk alone', async () => {
  await start('a', true)
  said = 'quiet'
  await act(async () => session.stopDictationSession({ mode: 'attach' }))
  await settle()
  assert.equal(saved.length, 1) // The person asked to attach it; that failed, and so did the text.
  assert.equal(live, 0)
  opened = 0
  claims.length = 0
  failure = null
  const stored = JSON.stringify({ ...dom.localStorage })

  // Meanwhile a meeting holds the microphone in the main process.
  await press(retries())
  assert.equal(opened, 0)
  assert.deepEqual(claims, [])
  assert.equal(saved.length, 1)
  assert.equal(session.getDictationSessionSnapshot().phase, 'idle')
  assert.doesNotMatch(stored, /quiet/)
  assert.equal(loadComposerDraft('t1:a')?.text, 'quiet')
})

test('what the person wrote meanwhile stays, selected or not', async () => {
  const box = dom.document.createElement('div')

  box.textContent = 'typed meanwhile'
  dom.document.body.append(box)
  await dictate('late words')
  failure = null
  let replaced: string | undefined

  session.registerDictationPresenter('a', {
    draftKey: 't1:a',
    visible: true,
    insertText: () => {
      replaced = dom.getSelection()?.toString()
    },
    send: () => {},
  })
  dom.getSelection()?.selectAllChildren(box)
  assert.equal(dom.getSelection()?.toString(), 'typed meanwhile')
  await press(retries())
  assert.equal(replaced, '')
  box.remove()

  // With its chat closed, the text joins the draft and the person is told where.
  session.resetDictationSession()
  saveComposerDraft('t1:a', {
    text: 'typed meanwhile',
    filePaths: ['/work/a.png'],
    folderPaths: [],
  })
  failure = new Error('fetch failed')
  await dictate('late words')
  failure = null
  await press(retries())
  assert.equal(loadComposerDraft('t1:a')?.text, 'typed meanwhile late words')
  assert.deepEqual(loadComposerDraft('t1:a')?.filePaths, ['/work/a.png'])
  assert.match(page(), /Dictation saved as draft.*Added to "Chat a"/)
})

test('a recording whose text already landed is not offered again', async () => {
  failure = null
  const inserted: string[] = []

  session.registerDictationPresenter('a', {
    draftKey: 't1:a',
    visible: true,
    insertText: (text) => inserted.push(text),
    send: () => {
      throw atlasError({ message: 'Not now.', code: 'busy' })
    },
  })
  await dictate('landed')
  assert.deepEqual(inserted, ['landed'])
  assert.match(page(), /Voice input failed/)
  assert.equal(retries().length, 0)
})

test('no restart nobody asked for happens while a recording is kept or sent again', async () => {
  const dismiss = () =>
    press([...dom.document.querySelectorAll<HTMLElement>('[aria-label="Dismiss"]')])

  assert.equal(rendererHasRestartActivity(), false)
  await dictate('failed')
  assert.equal(session.getDictationSessionSnapshot().phase, 'idle')
  assert.equal(rendererHasRestartActivity(), true)
  await dismiss()
  assert.equal(rendererHasRestartActivity(), false)

  failure = null
  await leaveOn('left on')
  assert.equal(rendererHasRestartActivity(), true)
  const answer = Promise.withResolvers<void>()

  hold = answer.promise
  const [button] = waiting()

  await press([button!, button!])
  assert.equal(rendererHasRestartActivity(), true)
  answer.resolve()
  await settle()
  assert.equal(rendererHasRestartActivity(), false)
})

test('it says it is working until the text arrives, and reloading the window stops it', async () => {
  await dictate('slow')
  failure = null
  let answer = Promise.withResolvers<void>()

  hold = answer.promise
  await press(retries())
  assert.match(page(), /Transcribing….*Chat a/)
  assert.equal(signal?.aborted, false)
  answer.resolve()
  await settle()
  assert.doesNotMatch(page(), /Transcribing…/)
  assert.equal(loadComposerDraft('t1:a')?.text, 'slow')

  failure = new Error('fetch failed')
  await dictate('gone')
  failure = null
  answer = Promise.withResolvers()
  hold = answer.promise
  await press(retries())
  dom.dispatchEvent(new dom.Event('pagehide'))
  assert.equal(signal?.aborted, true)
  answer.resolve()
  await settle()
  assert.equal(loadComposerDraft('t1:a')?.text, 'slow')
})

test('the recording is let go when the notice is closed or trying again works', async () => {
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
    await press([...dom.document.querySelectorAll<HTMLElement>('[aria-label="Dismiss"]')])
    assert.equal(await kept(), 0)
    await dictate('again')
    assert.ok((await kept()) > 0)
    failure = null
    await press(retries())
    assert.equal(await kept(), 0)
  } finally {
    globalThis.Blob = NativeBlob
  }
})
