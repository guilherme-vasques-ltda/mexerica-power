import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { NotesCommand } from '../personal-notes/contract'

const dom = new Window({ url: 'http://localhost/' })

for (const key of ['window', 'document', 'navigator', 'localStorage'] as const)
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: Reflect.get(dom, key),
  })

type Track = { stopped: boolean; stop(): void }
const track = (): Track => ({
  stopped: false,
  stop() {
    this.stopped = true
  },
})

let micAway = false
const askedAudio: unknown[] = []
const errors: string[] = []
let grants: ((stream: { getTracks(): Track[] }) => void)[] = []
const recorders: FakeRecorder[] = []
const saved: string[] = []
let transcribeFails = true
let transcript = 'Fechamos o pedido de janeiro.'
let team = 'team-a'
let micTaken = false
let micIpcFails = false
const micHeld: string[] = []
let saveFails = true
let transcribed = 0
const teamsSent: string[] = []
const summarized: string[] = []

class FakeRecorder {
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  private stopListeners: (() => void)[] = []
  constructor() {
    recorders.push(this)
  }
  start() {
    this.state = 'recording'
  }
  addEventListener(type: string, listener: () => void) {
    if (type === 'stop') this.stopListeners.push(listener)
  }
  endOnItsOwn() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['fala']) })
    for (const listener of this.stopListeners) listener()
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['fala']) })
    for (const listener of this.stopListeners) listener()
  }
}

Object.defineProperty(globalThis, 'MediaRecorder', { configurable: true, value: FakeRecorder })
Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: {
    getUserMedia: ({ audio }: { audio: unknown }) => {
      askedAudio.push(audio)
      if (micAway)
        return Promise.reject(Object.assign(new Error('gone'), { name: 'OverconstrainedError' }))

      return new Promise((resolve) => {
        grants.push(resolve)
      })
    },
  },
})
Object.assign(window, {
  api: {
    voiceTranscribe: async (teamId: string) => {
      transcribed += 1
      teamsSent.push(teamId)
      if (transcribeFails) throw new Error('offline')

      return { text: transcript }
    },
    // Nothing an earlier try sent ever arrived.
    mexericaPersonalNotes: async () => ({
      ok: false,
      status: 409,
      code: 'personal_notes_gone',
    }),
    globalDictationMic: async (action: string, kind: string) => {
      if (action === 'release') {
        micHeld.splice(micHeld.indexOf(kind), 1)

        return { ok: true }
      }
      if (micIpcFails) throw new Error('ipc')
      if (micTaken) return { ok: false }
      micHeld.push(kind)

      return { ok: true }
    },
  },
})
mock.module('../personal-notes/actions', () => ({
  fieldsOf: (note: unknown) => note,
  apply: async (_: unknown, command: NotesCommand) => {
    if (saveFails) throw new Error('offline')
    if (command.kind === 'note.create') saved.push(command.fields.body)

    return { rev: 1 }
  },
}))
mock.module('./meetingSummaryStore', () => ({
  summarizeMeetingNote: async (_: unknown, note: { id: string; body: string }) => {
    summarized.push(note.body)
  },
}))
mock.module('../../lib/analytics', () => ({ activeTeam: () => team }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    info() {},
    error: (_title: string, description?: string) => errors.push(description ?? ''),
    success() {},
  },
}))

const session = await import('./localMeetingSession')
const { saveMicrophone } = await import('../voice/microphone')
const scope = (teamId: string) => ({ server: 'https://exemplo.invalid', teamId, userId: 'u1' })
const start = (teamId: string, summarize?: boolean) =>
  session.startLocalMeeting({
    scope: scope(teamId),
    title: 'Pedido de janeiro',
    participants: ['Ana'],
    consentConfirmed: true,
    summarize,
  })

beforeEach(() => {
  session.cancelLocalMeeting()
  grants = []
  recorders.length = 0
  saved.length = 0
  teamsSent.length = 0
  summarized.length = 0
  transcribed = 0
  transcribeFails = true
  saveFails = true
  transcript = 'Fechamos o pedido de janeiro.'
  team = 'team-a'
  micTaken = false
  micIpcFails = false
  micHeld.length = 0
  micAway = false
  askedAudio.length = 0
  errors.length = 0
  saveMicrophone(null)
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test('cancelling while the microphone is being granted never starts a recording', async () => {
  const pending = start('team-a')

  assert.equal(session.getLocalMeetingSnapshot().phase, 'starting')
  await flush()
  session.cancelLocalMeeting()
  assert.deepEqual(micHeld, [])
  const mic = track()

  grants[0]!({ getTracks: () => [mic] })
  assert.equal(await pending, false)
  assert.equal(mic.stopped, true)
  assert.equal(recorders.length, 0)
  assert.deepEqual(micHeld, [])
  assert.equal(session.getLocalMeetingSnapshot().phase, 'idle')
})

test('a late chunk from a cancelled meeting never reaches the next one', async () => {
  const first = start('team-a')

  await flush()
  grants[0]!({ getTracks: () => [track()] })
  await first
  const old = recorders[0]!

  session.cancelLocalMeeting()
  const second = start('team-b')

  await flush()
  grants[1]!({ getTracks: () => [track()] })
  await second
  old.ondataavailable?.({ data: new Blob(['cancelado']) })
  transcribeFails = false
  saveFails = false
  await session.stopAndSaveLocalMeeting()
  assert.deepEqual(teamsSent, ['team-b'])
  assert.equal(saved.length, 1)
})

test('a retry transcribes the kept audio again before saving the note', async () => {
  const pending = start('team-a')

  await flush()
  grants[0]!({ getTracks: () => [track()] })
  await pending
  await session.stopAndSaveLocalMeeting()
  const failed = session.getLocalMeetingSnapshot()

  assert.equal(failed.phase, 'error')
  assert.ok(failed.recovery?.audioBlob)
  transcribeFails = false
  saveFails = false
  await session.retrySaveMeetingRecovery()
  assert.equal(transcribed, 2)
  assert.equal(saved.length, 1)
  assert.match(saved[0]!, /Fechamos o pedido de janeiro\./)
  assert.equal(session.getLocalMeetingSnapshot().phase, 'idle')
})

test('a retry that still cannot transcribe saves the note and keeps the audio to download', async () => {
  const pending = start('team-a')

  await flush()
  grants[0]!({ getTracks: () => [track()] })
  await pending
  await session.stopAndSaveLocalMeeting()
  saveFails = false
  await session.retrySaveMeetingRecovery()
  const after = session.getLocalMeetingSnapshot()

  assert.equal(saved.length, 1)
  assert.equal(after.phase, 'error')
  assert.ok(after.recovery?.audioBlob)
})

test('a recorder whose stop throws still finishes the meeting', async () => {
  const pending = start('team-a')

  await flush()
  grants[0]!({ getTracks: () => [track()] })
  await pending
  recorders[0]!.stop = () => {
    throw new Error('gone')
  }
  transcribeFails = false
  saveFails = false
  await session.stopAndSaveLocalMeeting()
  assert.notEqual(session.getLocalMeetingSnapshot().phase, 'transcribing')
})

test('a meeting in another window keeps this one from opening the microphone', async () => {
  micTaken = true
  assert.equal(await start('team-a'), false)
  assert.equal(grants.length, 0)
  assert.equal(session.getLocalMeetingSnapshot().phase, 'idle')
})

test('the microphone claim is given back when the meeting ends', async () => {
  const pending = start('team-a')

  await flush()
  grants[0]!({ getTracks: () => [track()] })
  await pending
  assert.deepEqual(micHeld, ['meeting'])
  transcribeFails = false
  saveFails = false
  await session.stopAndSaveLocalMeeting()
  assert.deepEqual(micHeld, [])
})

test('an empty transcript keeps the audio for download and a retry', async () => {
  const pending = start('team-a')

  await flush()
  grants[0]!({ getTracks: () => [track()] })
  await pending
  transcribeFails = false
  saveFails = false
  transcript = ''
  await session.stopAndSaveLocalMeeting()
  assert.equal(saved.length, 1)
  assert.ok(session.getLocalMeetingSnapshot().recovery?.audioBlob)
})

test('a meeting kept for another team is neither retried nor offered here', async () => {
  const pending = start('team-a')

  await flush()
  grants[0]!({ getTracks: () => [track()] })
  await pending
  await session.stopAndSaveLocalMeeting()
  team = 'team-b'
  transcribeFails = false
  saveFails = false
  await session.retrySaveMeetingRecovery()
  assert.equal(transcribed, 1)
  assert.equal(saved.length, 0)
  assert.equal(session.recoveryForActiveTeam(), null)
})

test('a failed claim is a refusal, never permission to open the microphone', async () => {
  micIpcFails = true
  assert.equal(await start('team-a'), false)
  assert.equal(grants.length, 0)
})

test('a recorder that stops by itself saves what was recorded and lets the microphone go', async () => {
  const pending = start('team-a')
  const mic = track()

  await flush()
  grants[0]!({ getTracks: () => [mic] })
  await pending
  transcribeFails = false
  saveFails = false
  recorders[0]!.endOnItsOwn()
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(mic.stopped, true)
  assert.deepEqual(micHeld, [])
  assert.equal(saved.length, 1)
  assert.equal(session.getLocalMeetingSnapshot().phase, 'idle')
})

test('the summary is asked for only after the note is saved, and only when it was left on', async () => {
  for (const summarize of [true, false]) {
    const pending = start('team-a', summarize)

    await flush()
    grants.at(-1)!({ getTracks: () => [track()] })
    await pending
    transcribeFails = false
    saveFails = true
    await session.stopAndSaveLocalMeeting()
    assert.equal(summarized.length, summarize ? 0 : 1)
    saveFails = false
    await session.retrySaveMeetingRecovery()
    assert.deepEqual(summarized, [saved[0]])
  }
})

test('a meeting asks for the chosen microphone and does not record through another one', async () => {
  saveMicrophone({ id: 'usb-1', label: 'Headset' })
  micAway = true
  assert.equal(await start('team-a'), false)
  assert.deepEqual(askedAudio, [{ deviceId: { exact: 'usb-1' } }])
  assert.equal(recorders.length, 0)
  assert.deepEqual(micHeld, [])
  assert.equal(session.getLocalMeetingSnapshot().phase, 'idle')
  assert.match(errors.at(-1) ?? '', /^The microphone you chose is not connected\./)
})
