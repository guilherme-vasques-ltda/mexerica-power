import assert from 'node:assert/strict'
import test from 'node:test'

import { createDictationCapture } from './globalDictationCapture.ts'
import { MicrophoneMissingError } from './microphone.ts'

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

function fakeRecorder(onData: (data: Blob) => void, holdStop = false) {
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
      if (!holdStop) onStop?.()
    },
    finishStop() {
      onStop?.()
    },
    addEventListener(_: 'stop', listener: () => void) {
      onStop = listener
    },
  }

  return recorder
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(overrides: Partial<DictationCaptureDeps> = {}) {
  const notices: DictationNotice[] = []
  const delivered: string[] = []
  const sentTo: string[] = []
  const grants: ((stream: { getTracks(): FakeTrack[] }) => void)[] = []
  let team: string | null = 'team-a'
  let meeting = false
  let chat = false
  let otherWindow = false
  const held = { count: 0 }
  const capture = createDictationCapture({
    getUserMedia: () => new Promise((resolve) => grants.push(resolve)),
    createRecorder: (_, onData) => fakeRecorder(onData),
    transcribe: async (teamId, _blob, _mime, current) => {
      await Promise.resolve()
      if (!current()) return ''
      sentTo.push(teamId)

      return 'Enviar a proposta até sexta.'
    },
    deliver: async (text) => {
      delivered.push(text)
    },
    activeTeam: () => team,
    micBusy: () => (meeting ? 'meeting' : chat ? 'dictation' : null),
    claimMic: async () => {
      if (otherWindow) return null
      held.count += 1
      let done = false

      return () => {
        if (!done) held.count -= 1
        done = true
      }
    },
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
    setChat: (next: boolean) => {
      chat = next
    },
    setOtherWindow: (next: boolean) => {
      otherWindow = next
    },
    held,
  }
}

test('a press while the microphone is being granted does not open a second capture', async () => {
  const s = setup()
  const first = s.capture.toggle()
  const second = s.capture.toggle()

  assert.equal(s.capture.phase(), 'starting')
  await flush()
  assert.equal(s.grants.length, 1)
  const { track, stream } = fakeStream()

  await flush()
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

  await flush()
  s.capture.cancel()
  assert.equal(s.capture.phase(), 'idle')
  const { track, stream } = fakeStream()

  s.grants[0]!(stream)
  await pending
  assert.equal(track.stopped, true)
  assert.equal(s.capture.phase(), 'idle')
  assert.equal(s.held.count, 0)
  assert.deepEqual(s.sentTo, [])
})

test('a cancel while the microphone is being reserved never asks for it', async () => {
  const s = setup()
  const pending = s.capture.toggle()

  s.capture.cancel()
  await pending
  assert.equal(s.grants.length, 0)
  assert.equal(s.held.count, 0)
})

test('a meeting cancels an open dictation without sending or copying its audio', async () => {
  const s = setup()
  const pending = s.capture.toggle()
  const { track, stream } = fakeStream()

  await flush()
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

  await flush()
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

  await flush()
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

  await flush()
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

  const away = setup({ getUserMedia: () => Promise.reject(new MicrophoneMissingError()) })

  await away.capture.toggle()
  assert.equal(away.capture.phase(), 'idle')
  assert.deepEqual(away.notices, ['mic_missing'])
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

test('switching teams while recording drops the capture at the next chunk', async () => {
  let push: (data: Blob) => void = () => {}
  const s = setup({
    createRecorder: (_, onData) => {
      push = onData

      return fakeRecorder(onData)
    },
  })
  const pending = s.capture.toggle()
  const { track, stream } = fakeStream()

  await flush()
  s.grants[0]!(stream)
  await pending
  s.setTeam('team-b')
  push(new Blob(['fala']))
  s.setTeam('team-a')
  await s.capture.stop()
  assert.equal(track.stopped, true)
  assert.equal(s.capture.phase(), 'idle')
  assert.deepEqual(s.sentTo, [])
  assert.deepEqual(s.notices, ['team_changed'])
})

test('nothing is sent when the capture is cancelled before the upload starts', async () => {
  let release: () => void = () => {}
  const sent: string[] = []
  const s = setup({
    transcribe: async (teamId, _blob, _mime, current) => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      if (!current()) return ''
      sent.push(teamId)

      return 'texto'
    },
  })
  const pending = s.capture.toggle()

  await flush()
  s.grants[0]!(fakeStream().stream)
  await pending
  const stopping = s.capture.stop()

  await new Promise((resolve) => setTimeout(resolve, 0))
  s.capture.cancel()
  release()
  await stopping
  assert.deepEqual(sent, [])
  assert.deepEqual(s.delivered, [])
})

test('the chat dictation keeps the microphone; the shortcut waits', async () => {
  const s = setup()

  s.setChat(true)
  await s.capture.toggle()
  await flush()
  assert.equal(s.grants.length, 0)
  assert.deepEqual(s.notices, ['mic_busy'])
})

test('a slow stop of an old capture never releases a newer one', async () => {
  let held: ReturnType<typeof fakeRecorder> | undefined
  const streams = [fakeStream(), fakeStream()]
  let next = 0
  const s = setup({
    getUserMedia: () => Promise.resolve(streams[next++]!.stream),
    createRecorder: (_, onData) => {
      const recorder = fakeRecorder(onData, held === undefined)

      held ??= recorder

      return recorder
    },
  })

  await s.capture.toggle()
  const stopping = s.capture.stop()

  s.capture.cancel()
  await s.capture.toggle()
  assert.equal(s.capture.phase(), 'recording')
  held!.finishStop()
  await stopping
  assert.equal(streams[0]!.track.stopped, true)
  assert.equal(streams[1]!.track.stopped, false)
  assert.equal(s.capture.phase(), 'recording')
})

test('another window holding the microphone keeps the shortcut from opening it', async () => {
  const s = setup()

  s.setOtherWindow(true)
  await s.capture.toggle()
  assert.equal(s.grants.length, 0)
  assert.equal(s.capture.phase(), 'idle')
  assert.deepEqual(s.notices, ['mic_busy'])
})

test('every way a capture ends gives the microphone back', async () => {
  const s = setup()
  const first = s.capture.toggle()

  await flush()
  s.grants[0]!(fakeStream().stream)
  await first
  assert.equal(s.held.count, 1)
  await s.capture.stop()
  assert.equal(s.held.count, 0)

  const second = s.capture.toggle()

  await flush()
  s.capture.cancel()
  s.grants[1]!(fakeStream().stream)
  await second
  assert.equal(s.held.count, 0)
})

test('text that arrives after switching teams is never copied', async () => {
  let finish: (text: string) => void = () => {}
  const s = setup({
    transcribe: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })
  const pending = s.capture.toggle()

  await flush()
  s.grants[0]!(fakeStream().stream)
  await pending
  const stopping = s.capture.stop()

  await flush()
  s.setTeam('team-b')
  finish('texto da equipe A')
  await stopping
  assert.deepEqual(s.delivered, [])
  assert.deepEqual(s.notices, ['team_changed'])
})

test('a recorder that stops by itself still transcribes and lets the microphone go', async () => {
  let end: () => void = () => {}
  const s = setup({
    createRecorder: (_, onData) => {
      const recorder = fakeRecorder(onData)
      const listen = recorder.addEventListener.bind(recorder)

      recorder.addEventListener = (type, listener, options) => {
        end = () => {
          recorder.state = 'inactive'
          onData(new Blob(['voz']))
          listener()
        }
        listen(type, listener, options)
      }

      return recorder
    },
  })
  const pending = s.capture.toggle()
  const { track, stream } = fakeStream()

  await flush()
  s.grants[0]!(stream)
  await pending
  end()
  await flush()
  await flush()
  assert.equal(track.stopped, true)
  assert.equal(s.held.count, 0)
  assert.equal(s.capture.phase(), 'idle')
  assert.deepEqual(s.delivered, ['Enviar a proposta até sexta.'])
})
