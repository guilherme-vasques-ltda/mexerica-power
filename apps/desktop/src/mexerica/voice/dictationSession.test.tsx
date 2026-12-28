import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

import {
  claimComposerDrafts,
  clearComposerDrafts,
  loadComposerDraft,
} from '../../components/agent/panel/composerDrafts'

const toastInfoCalls: {
  title: unknown
  description: unknown
  opts?: { action?: { label: string; onClick: () => void } }
}[] = []

mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: {
    info: (
      title: unknown,
      description?: unknown,
      opts?: { action?: { label: string; onClick: () => void } },
    ) => toastInfoCalls.push({ title, description, opts }),
    error: () => {},
    apiError: () => {},
    success: () => {},
  },
}))

let nextSavedPaths: string[] | Error = ['/attachments/native-audio.webm']

mock.module('../../api', () => ({
  api: {
    savePastedAttachments: async () => {
      if (nextSavedPaths instanceof Error) throw nextSavedPaths

      return nextSavedPaths
    },
  },
}))

const dom = new Window()
let stoppedTracks = 0
let closedAudioContexts = 0
let startedRecorders = 0

class FakeMediaRecorder {
  static readonly isTypeSupported = () => true
  state: 'inactive' | 'recording' = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null

  start() {
    this.state = 'recording'
    startedRecorders += 1
  }

  stop() {
    if (this.state !== 'recording') return
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }) })
    this.onstop?.()
  }
}

class FakeAudioContext {
  state = 'running'
  resume = async () => {}
  createAnalyser = () => ({
    fftSize: 1024,
    getByteTimeDomainData: (arr: Uint8Array) => arr.fill(128),
  })
  createMediaStreamSource = () => ({ connect: () => {} })
  close = async () => {
    closedAudioContexts += 1
  }
}

function fakeStream() {
  return {
    getTracks: () => [
      {
        stop: () => {
          stoppedTracks += 1
        },
      },
    ],
  }
}

Object.defineProperty(dom.navigator, 'mediaDevices', {
  configurable: true,
  value: { getUserMedia: async () => fakeStream() },
})

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  MediaRecorder: FakeMediaRecorder,
  AudioContext: FakeAudioContext,
  navigator: dom.navigator,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const {
  cancelDictationSession,
  getDictationSessionSnapshot,
  registerDictationPresenter,
  resetDictationSession,
  startDictationSession,
  stopDictationSession,
} = await import('./dictationSession')

beforeEach(() => {
  toastInfoCalls.length = 0
  nextSavedPaths = ['/attachments/native-audio.webm']
  stoppedTracks = 0
  closedAudioContexts = 0
  startedRecorders = 0
  clearComposerDrafts()
  claimComposerDrafts('user-1')
  resetDictationSession()
})

afterEach(() => {
  resetDictationSession()
})

test('delivers transcript strictly to originating conversation draft when switched away', async () => {
  const otherTabInserts: string[] = []
  let openedOrigin = 0

  const unregisterOrigin = registerDictationPresenter('t1:conv-a', {
    draftKey: 't1:conv-a',
    visible: true,
    insertText: () => {
      throw new Error('origin was unmounted before delivery')
    },
    send: () => {
      throw new Error('must never auto-send when away')
    },
  })

  await startDictationSession({
    target: {
      ownerKey: 't1:conv-a',
      draftKey: 't1:conv-a',
      label: 'Alpha',
      teamId: 't1',
      open: () => {
        openedOrigin += 1
      },
    },
    canSubscribe: true,
    transcribe: async () => ({ text: 'hello from alpha', language: 'en' }),
  })

  assert.equal(getDictationSessionSnapshot().phase, 'recording')
  assert.equal(getDictationSessionSnapshot().presented, true)

  // User switches to conversation B; Alpha unmounts.
  unregisterOrigin()
  registerDictationPresenter('t1:conv-b', {
    draftKey: 't1:conv-b',
    visible: true,
    insertText: (text) => otherTabInserts.push(text),
    send: () => {},
  })
  assert.equal(getDictationSessionSnapshot().presented, false)

  // Stop with send=true while away: must save as draft in Alpha, never send or leak to Beta.
  stopDictationSession({ send: true })
  await new Promise((r) => setTimeout(r, 20))

  assert.deepEqual(otherTabInserts, [])
  assert.equal(loadComposerDraft('t1:conv-b'), null)
  assert.equal(loadComposerDraft('t1:conv-a')?.text, 'hello from alpha')
  assert.equal(toastInfoCalls.length, 1)
  assert.equal(toastInfoCalls[0]?.title, 'Dictation saved as draft')
  toastInfoCalls[0]?.opts?.action?.onClick()
  assert.equal(openedOrigin, 1)
  assert.equal(stoppedTracks, 1)
  assert.equal(closedAudioContexts, 1)
})

test('second concurrent start in another conversation does not overwrite active recording', async () => {
  let openedAlpha = 0

  await startDictationSession({
    target: {
      ownerKey: 't1:conv-a',
      draftKey: 't1:conv-a',
      label: 'Alpha',
      teamId: 't1',
      open: () => {
        openedAlpha += 1
      },
    },
    canSubscribe: true,
    transcribe: async () => ({ text: 'alpha', language: 'en' }),
  })

  await startDictationSession({
    target: {
      ownerKey: 't1:conv-b',
      draftKey: 't1:conv-b',
      label: 'Beta',
      teamId: 't1',
    },
    canSubscribe: true,
    transcribe: async () => ({ text: 'beta', language: 'en' }),
  })

  assert.equal(getDictationSessionSnapshot().target?.ownerKey, 't1:conv-a')
  assert.equal(toastInfoCalls.length, 1)
  assert.equal(toastInfoCalls[0]?.title, 'Dictation is active in another conversation')
  toastInfoCalls[0]?.opts?.action?.onClick()
  assert.equal(openedAlpha, 1)
})

test('native audio attach delivers path when supported and falls back to transcription on failure', async () => {
  const attached: string[] = []
  let transcribed = 0

  registerDictationPresenter('t1:conv-a', {
    draftKey: 't1:conv-a',
    visible: true,
    insertText: () => {},
    attachFile: (p) => attached.push(p),
    send: () => {},
  })

  await startDictationSession({
    target: {
      ownerKey: 't1:conv-a',
      draftKey: 't1:conv-a',
      label: 'Alpha',
      teamId: 't1',
      supportsNativeAudio: true,
    },
    canSubscribe: true,
    transcribe: async () => {
      transcribed += 1

      return { text: 'fallback text', language: 'en' }
    },
  })

  stopDictationSession({ mode: 'attach' })
  await new Promise((r) => setTimeout(r, 20))

  assert.deepEqual(attached, ['/attachments/native-audio.webm'])
  assert.equal(transcribed, 0)

  // Now fail saving audio: should transparently fall back to transcription.
  nextSavedPaths = new Error('save failed')
  const inserted: string[] = []

  registerDictationPresenter('t1:conv-a', {
    draftKey: 't1:conv-a',
    visible: true,
    insertText: (text) => inserted.push(text),
    attachFile: (p) => attached.push(p),
    send: () => {},
  })

  await startDictationSession({
    target: {
      ownerKey: 't1:conv-a',
      draftKey: 't1:conv-a',
      label: 'Alpha',
      teamId: 't1',
      supportsNativeAudio: true,
    },
    canSubscribe: true,
    transcribe: async () => {
      transcribed += 1

      return { text: 'fallback text', language: 'en' }
    },
  })

  stopDictationSession({ mode: 'attach' })
  await new Promise((r) => setTimeout(r, 20))

  assert.equal(transcribed, 1)
  assert.deepEqual(inserted, ['fallback text'])
})

test('cleans up MediaStream tracks and AudioContext on cancel and pagehide', async () => {
  await startDictationSession({
    target: { ownerKey: 't1:conv-a', draftKey: 't1:conv-a', label: 'Alpha', teamId: 't1' },
    canSubscribe: true,
    transcribe: async () => ({ text: 'ignored', language: 'en' }),
  })

  assert.ok(startedRecorders > 0)
  cancelDictationSession()
  assert.equal(getDictationSessionSnapshot().phase, 'idle')
  assert.equal(stoppedTracks, 1)
  assert.equal(closedAudioContexts, 1)

  // Start again and trigger pagehide.
  await startDictationSession({
    target: { ownerKey: 't1:conv-a', draftKey: 't1:conv-a', label: 'Alpha', teamId: 't1' },
    canSubscribe: true,
    transcribe: async () => ({ text: 'ignored', language: 'en' }),
  })
  dom.dispatchEvent(new dom.Event('pagehide'))
  assert.equal(getDictationSessionSnapshot().phase, 'idle')
  assert.equal(stoppedTracks, 2)
  assert.equal(closedAudioContexts, 2)
})

test('suspect automatic dictation stays editable, without changing its words', async () => {
  const phrase = 'O prazo é sexta. '.repeat(15)
  const given: string[] = []
  let sent = 0
  const unregister = registerDictationPresenter('t1:dictated', {
    draftKey: 't1:dictated',
    visible: true,
    insertText: (text) => given.push(text),
    send: () => {
      sent++
    },
  })
  const clock = Date.now

  try {
    await startDictationSession({
      target: {
        ownerKey: 't1:dictated',
        draftKey: 't1:dictated',
        teamId: 't1',
        label: 'Dictation',
      },
      canSubscribe: true,
      transcribe: async () => ({ text: phrase, language: 'pt' }),
    })
    Date.now = () => clock() + 6000
    stopDictationSession({ send: true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(sent, 0)
    assert.deepEqual(given, [phrase])
    assert.match(String(toastInfoCalls.at(-1)?.description), /repeated/u)
  } finally {
    Date.now = clock
    unregister()
  }
})
