// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'bun:test'

import { Window } from 'happy-dom'

const dom = new Window({ url: 'http://localhost/' })

Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.document })
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: dom.localStorage })

let stoppedTracks = 0
let resolvePendingMic: ((stream: MediaStream) => void) | null = null
let holdNextMic = false
let micAway = false
const askedAudio: unknown[] = []
const errors: string[] = []

function makeStream(): MediaStream {
  return {
    getTracks: () => [
      {
        stop: () => {
          stoppedTracks += 1
        },
        addEventListener: () => {},
      },
    ],
  } as unknown as MediaStream
}

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    languages: ['en'],
    mediaDevices: {
      getUserMedia: ({ audio }: { audio: unknown }) => {
        askedAudio.push(audio)
        if (micAway)
          return Promise.reject(Object.assign(new Error('gone'), { name: 'OverconstrainedError' }))
        if (holdNextMic) {
          holdNextMic = false

          return new Promise<MediaStream>((resolve) => {
            resolvePendingMic = resolve
          })
        }

        return Promise.resolve(makeStream())
      },
    },
  },
})

class FakeAudioContext {
  state = 'running'
  createAnalyser() {
    return { fftSize: 1024, getByteTimeDomainData: () => {} }
  }
  createMediaStreamSource() {
    return { connect: () => {} }
  }
  close() {
    return Promise.resolve()
  }
}

class FakeMediaRecorder {
  static readonly isTypeSupported = () => true
  state: 'inactive' | 'recording' = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  start() {
    this.state = 'recording'
  }
  stop() {
    if (this.state !== 'recording') return
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['audio'], { type: 'audio/webm' }) })
    this.onstop?.()
  }
}

Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FakeAudioContext })
Object.defineProperty(globalThis, 'MediaRecorder', { configurable: true, value: FakeMediaRecorder })

mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: {
    info: () => {},
    error: (_title: string, description?: string) => errors.push(description ?? ''),
    apiError: () => {},
  },
}))

const { claimComposerDrafts, loadComposerDraft } =
  await import('../../components/agent/panel/composerDrafts')
const {
  cancelDictationSession,
  getDictationSessionSnapshot,
  registerDictationPresenter,
  resetDictationSession,
  startDictationSession,
  stopDictationSession,
} = await import('./dictationSession')
const { saveMicrophone } = await import('./microphone')

beforeEach(() => {
  dom.localStorage.clear()
  claimComposerDrafts('user-1')
  stoppedTracks = 0
  holdNextMic = false
  micAway = false
  askedAudio.length = 0
  errors.length = 0
  resolvePendingMic = null
  resetDictationSession()
})

test('hidden mounted presenter uses appendHidden and never insertText or send', async () => {
  let insertCalled = 0
  let sendCalled = 0
  const appended: string[] = []

  registerDictationPresenter('inst-home', {
    draftKey: 't1:new',
    visible: false,
    insertText: () => {
      insertCalled += 1
    },
    appendHidden: (text) => {
      appended.push(text)
    },
    send: () => {
      sendCalled += 1
    },
  })

  await startDictationSession({
    target: { ownerKey: 'inst-home', draftKey: 't1:new', label: 'New conversation', teamId: 't1' },
    canSubscribe: true,
    transcribe: async () => ({ text: 'kept in hidden draft', language: 'en' }),
  })

  stopDictationSession({ send: true })
  await new Promise((r) => setTimeout(r, 20))

  assert.equal(insertCalled, 0)
  assert.equal(sendCalled, 0)
  assert.deepEqual(appended, ['kept in hidden draft'])
})

test('cancelling while getUserMedia is pending stops stale stream even after a new start', async () => {
  holdNextMic = true
  const firstStart = startDictationSession({
    target: { ownerKey: 'a', draftKey: 't1:a', label: 'A', teamId: 't1' },
    canSubscribe: true,
    transcribe: async () => ({ text: 'first', language: 'en' }),
  })

  await new Promise((r) => setTimeout(r, 5))
  cancelDictationSession()

  await startDictationSession({
    target: { ownerKey: 'b', draftKey: 't1:b', label: 'B', teamId: 't1' },
    canSubscribe: true,
    transcribe: async () => ({ text: 'second', language: 'en' }),
  })
  assert.equal(getDictationSessionSnapshot().target?.ownerKey, 'b')

  resolvePendingMic?.(makeStream())
  await firstStart
  assert.equal(stoppedTracks, 1)
  assert.equal(getDictationSessionSnapshot().target?.ownerKey, 'b')
})

test('drops delivery when signed-in account changes during transcription', async () => {
  let currentUser: string | undefined = 'user-1'

  await startDictationSession({
    target: {
      ownerKey: 'a',
      draftKey: 't1:a',
      label: 'A',
      teamId: 't1',
      userId: 'user-1',
    },
    canSubscribe: true,
    getCurrentUserId: () => currentUser,
    transcribe: async () => {
      currentUser = 'user-2'
      claimComposerDrafts('user-2')

      return { text: 'secret transcript', language: 'en' }
    },
  })

  stopDictationSession()
  await new Promise((r) => setTimeout(r, 20))

  assert.equal(loadComposerDraft('t1:a'), null)
})

test('a recorder that throws on stop still turns the microphone off', async () => {
  const original = FakeMediaRecorder.prototype.stop

  await startDictationSession({
    target: { ownerKey: 'a', draftKey: 't1:a', label: 'A', teamId: 't1' },
    canSubscribe: true,
    transcribe: async () => ({ text: 'never', language: 'en' }),
  })
  assert.equal(getDictationSessionSnapshot().phase, 'recording')
  FakeMediaRecorder.prototype.stop = () => {
    throw new Error('gone')
  }
  try {
    stopDictationSession({ send: true })
  } finally {
    FakeMediaRecorder.prototype.stop = original
  }
  assert.equal(stoppedTracks, 1)
  assert.equal(getDictationSessionSnapshot().phase, 'idle')
})

test('the chosen microphone is asked for exactly, and its absence is said without recording', async () => {
  const start = () =>
    startDictationSession({
      target: { ownerKey: 'a', draftKey: 't1:a', label: 'A', teamId: 't1' },
      canSubscribe: true,
      transcribe: async () => ({ text: 'first', language: 'en' }),
    })

  saveMicrophone({ id: 'usb-1', label: 'Headset' })
  await start()
  assert.equal(getDictationSessionSnapshot().phase, 'recording')
  cancelDictationSession()

  micAway = true
  await start()
  assert.equal(getDictationSessionSnapshot().phase, 'idle')
  assert.deepEqual(askedAudio, [{ deviceId: { exact: 'usb-1' } }, { deviceId: { exact: 'usb-1' } }])
  assert.equal(errors.length, 1)
  assert.match(errors[0]!, /^The microphone you chose is not connected\./)
})
