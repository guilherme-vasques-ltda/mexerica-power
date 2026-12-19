import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { NotesCommand } from '../personal-notes/contract'

const dom = new Window()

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

let grants: ((stream: { getTracks(): Track[] }) => void)[] = []
const recorders: FakeRecorder[] = []
const saved: string[] = []
let transcribeFails = true
let saveFails = true
let transcribed = 0
const teamsSent: string[] = []

class FakeRecorder {
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  private stopListener: (() => void) | null = null
  constructor() {
    recorders.push(this)
  }
  start() {
    this.state = 'recording'
  }
  addEventListener(_: string, listener: () => void) {
    this.stopListener = listener
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['fala']) })
    this.stopListener?.()
  }
}

Object.defineProperty(globalThis, 'MediaRecorder', { configurable: true, value: FakeRecorder })
Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: {
    getUserMedia: () =>
      new Promise((resolve) => {
        grants.push(resolve)
      }),
  },
})
Object.assign(window, {
  api: {
    voiceTranscribe: async (teamId: string) => {
      transcribed += 1
      teamsSent.push(teamId)
      if (transcribeFails) throw new Error('offline')

      return { text: 'Fechamos o pedido de janeiro.' }
    },
    globalDictationSetMeetingActive: async () => ({ ok: true }),
  },
})
mock.module('../personal-notes/actions', () => ({
  apply: async (_: unknown, command: NotesCommand) => {
    if (saveFails) throw new Error('offline')
    if (command.kind === 'note.create') saved.push(command.fields.body)

    return { rev: 1 }
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { info() {}, error() {}, success() {} },
}))

const session = await import('./localMeetingSession')
const scope = (teamId: string) => ({ server: 'https://exemplo.invalid', teamId, userId: 'u1' })
const start = (teamId: string) =>
  session.startLocalMeeting({
    scope: scope(teamId),
    title: 'Pedido de janeiro',
    participants: ['Ana'],
    consentConfirmed: true,
  })

beforeEach(() => {
  session.cancelLocalMeeting()
  grants = []
  recorders.length = 0
  saved.length = 0
  teamsSent.length = 0
  transcribed = 0
  transcribeFails = true
  saveFails = true
})

test('cancelling while the microphone is being granted never starts a recording', async () => {
  const pending = start('team-a')

  assert.equal(session.getLocalMeetingSnapshot().phase, 'starting')
  session.cancelLocalMeeting()
  const mic = track()

  grants[0]!({ getTracks: () => [mic] })
  assert.equal(await pending, false)
  assert.equal(mic.stopped, true)
  assert.equal(recorders.length, 0)
  assert.equal(session.getLocalMeetingSnapshot().phase, 'idle')
})

test('a late chunk from a cancelled meeting never reaches the next one', async () => {
  const first = start('team-a')

  grants[0]!({ getTracks: () => [track()] })
  await first
  const old = recorders[0]!

  session.cancelLocalMeeting()
  const second = start('team-b')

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
