import assert from 'node:assert/strict'
import test from 'node:test'

import { createDictationCapture } from './globalDictationCapture.ts'

import type { DictationCaptureDeps, DictationNotice } from './globalDictationCapture.ts'

type FakeTrack = { stopped: boolean; stop(): void }

function fakeStream() {
  const track: FakeTrack = {
    stopped: false,
    stop() {
      this.stopped = true
    },
  }

  return { track, stream: { getTracks: () => [track] } }
}

function fakeRecorder(onData: (data: Blob) => void) {
  let onStop: (() => void) | null = null
  const recorder = {
    state: 'inactive',
    mimeType: 'audio/webm',
    start() {
      recorder.state = 'recording'
    },
    stop() {
      recorder.state = 'inactive'
      onData(new Blob(['voz']))
      onStop?.()
    },
    addEventListener(_: 'stop', listener: () => void) {
      onStop = listener
    },
  }

  return recorder
}

function setup(overrides: Partial<DictationCaptureDeps> = {}) {
  const notices: DictationNotice[] = []
  const delivered: string[] = []
  const sentTo: string[] = []
  const grants: ((stream: { getTracks(): FakeTrack[] }) => void)[] = []
  let team: string | null = 'team-a'
  let meeting = false
  const capture = createDictationCapture({
    getUserMedia: () => new Promise((resolve) => grants.push(resolve)),
    createRecorder: (_, onData) => fakeRecorder(onData),
    transcribe: async (teamId) => {
      sentTo.push(teamId)

      return 'Enviar a proposta até sexta.'
    },
    deliver: async (text) => {
      delivered.push(text)
    },
    activeTeam: () => team,
    meetingActive: () => meeting,
    inBackground: () => false,
    notify: (notice) => notices.push(notice),
    maxMs: 300_000,
    setTimer: () => 0,
    clearTimer: () => {},
    ...overrides,
  })

  return {
    capture,
    notices,
    delivered,
    sentTo,
    grants,
    setTeam: (next: string | null) => {
      team = next
    },
    setMeeting: (next: boolean) => {
      meeting = next
    },
  }
}

test('a press while the microphone is being granted does not open a second capture', async () => {
  const s = setup()
  const first = s.capture.toggle()
  const second = s.capture.toggle()

  assert.equal(s.capture.phase(), 'starting')
  assert.equal(s.grants.length, 1)
  const { track, stream } = fakeStream()

  s.grants[0]!(stream)
  await Promise.all([first, second])
  assert.equal(s.capture.phase(), 'recording')
  assert.equal(track.stopped, false)
  await s.capture.toggle()
  assert.equal(track.stopped, true)
  assert.deepEqual(s.delivered, ['Enviar a proposta até sexta.'])
  assert.equal(s.capture.phase(), 'idle')
})

test('a microphone granted after a cancel is stopped at once and never recorded', async () => {
  const s = setup()
  const pending = s.capture.toggle()

  s.capture.cancel()
  assert.equal(s.capture.phase(), 'idle')
  const { track, stream } = fakeStream()

  s.grants[0]!(stream)
  await pending
  assert.equal(track.stopped, true)
  assert.equal(s.capture.phase(), 'idle')
  assert.deepEqual(s.sentTo, [])
})

test('a meeting cancels an open dictation without sending or copying its audio', async () => {
  const s = setup()
  const pending = s.capture.toggle()
  const { track, stream } = fakeStream()

  s.grants[0]!(stream)
  await pending
  s.setMeeting(true)
  s.capture.cancel()
  assert.equal(track.stopped, true)
  assert.equal(s.capture.phase(), 'idle')
  await s.capture.toggle()
  assert.deepEqual(s.notices, ['paused_for_meeting'])
  assert.deepEqual(s.sentTo, [])
  assert.deepEqual(s.delivered, [])
})

test('the shortcut during a meeting cancels a capture instead of copying it', async () => {
  const s = setup()
  const pending = s.capture.toggle()
  const { track, stream } = fakeStream()

  s.grants[0]!(stream)
  await pending
  s.setMeeting(true)
  await s.capture.toggle()
  assert.equal(track.stopped, true)
  assert.deepEqual(s.delivered, [])
})

test('audio recorded for one team is never sent after switching to another', async () => {
  const s = setup()
  const pending = s.capture.toggle()

  s.grants[0]!(fakeStream().stream)
  await pending
  s.setTeam('team-b')
  await s.capture.stop()
  assert.deepEqual(s.sentTo, [])
  assert.deepEqual(s.notices, ['team_changed'])
})

test('a cancel while transcribing discards the text', async () => {
  let finish: (text: string) => void = () => {}
  const s = setup({
    transcribe: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })
  const pending = s.capture.toggle()

  s.grants[0]!(fakeStream().stream)
  await pending
  const stopping = s.capture.stop()

  await Promise.resolve()
  s.capture.cancel()
  finish('texto')
  await stopping
  assert.deepEqual(s.delivered, [])
  assert.equal(s.capture.phase(), 'idle')
})

test('no team or a refused microphone leaves nothing open', async () => {
  const noTeam = setup()

  noTeam.setTeam(null)
  await noTeam.capture.toggle()
  assert.deepEqual(noTeam.notices, ['no_team'])
  assert.equal(noTeam.grants.length, 0)

  const refused = setup({ getUserMedia: () => Promise.reject(new Error('denied')) })

  await refused.capture.toggle()
  assert.equal(refused.capture.phase(), 'idle')
  assert.deepEqual(refused.notices, ['mic_unavailable'])
})

test('a recorder that fails to start releases the microphone at once', async () => {
  for (const failure of ['construct', 'start'] as const) {
    const { track, stream } = fakeStream()
    const s = setup({
      getUserMedia: () => Promise.resolve(stream),
      createRecorder: (_, onData) => {
        if (failure === 'construct') throw new Error('unsupported')
        const recorder = fakeRecorder(onData)

        recorder.start = () => {
          throw new Error('busy')
        }

        return recorder
      },
    })

    await s.capture.toggle()
    assert.equal(track.stopped, true, failure)
    assert.equal(s.capture.phase(), 'idle', failure)
    assert.deepEqual(s.notices, ['mic_unavailable'], failure)
  }
})

test('a recorder that fails to stop still releases the microphone and copies nothing', async () => {
  const { track, stream } = fakeStream()
  const s = setup({
    getUserMedia: () => Promise.resolve(stream),
    createRecorder: (_, onData) => {
      const recorder = fakeRecorder(onData)

      recorder.stop = () => {
        throw new Error('gone')
      }

      return recorder
    },
  })

  await s.capture.toggle()
  await s.capture.toggle()
  assert.equal(track.stopped, true)
  assert.equal(s.capture.phase(), 'idle')
  assert.deepEqual(s.delivered, [])
})
