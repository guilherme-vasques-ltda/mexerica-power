import assert from 'node:assert/strict'
import test from 'node:test'

import { createDictationCapture } from '../voice/globalDictationCapture.ts'
import { MicrophoneMissingError } from '../voice/microphone.ts'

import { createShowOnScreen } from './session.ts'

import type { PanelView, RegionResult } from '../../../shared/mexerica/show-on-screen.ts'
import type { DictationCaptureDeps } from '../voice/globalDictationCapture.ts'
import type { AskResult, Destination, ShowOnScreenDeps } from './session.ts'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const picture = () => new Uint8Array([137, 80, 78, 71])

function fakeRecorder(onData: (data: Blob) => void, voice: string) {
  let onStop: (() => void) | null = null
  const recorder = {
    state: 'inactive',
    mimeType: 'audio/webm',
    start() {
      recorder.state = 'recording'
    },
    stop() {
      recorder.state = 'inactive'
      onData(new Blob([voice]))
      onStop?.()
    },
    addEventListener(_: 'stop', listener: () => void) {
      onStop = listener
    },
  }

  return recorder
}

/** The session over the real dictation capture, with a fixture voice and no paid call. */
function setup(
  voiceDeps: Partial<DictationCaptureDeps> = {},
  deps: Partial<ShowOnScreenDeps> = {},
) {
  const views: (PanelView | null)[] = []
  const asked: { key: string; text: string; bytes: number[] }[] = []
  const track = {
    stopped: 0,
    stop: () => {
      track.stopped += 1
    },
  }
  const state = {
    team: 'team-a' as string | null,
    busy: null as 'meeting' | 'dictation' | null,
    open: { key: 'chat-1', label: 'Bot de Vendas' } as Destination | null,
    picked: { ok: true, bytes: picture() } as RegionResult,
    result: 'sent' as AskResult,
    selections: 0,
    cancelled: 0,
    raised: 0,
    held: 0,
    tick: () => {},
  }
  const session = createShowOnScreen({
    select: async () => {
      state.selections += 1

      return state.picked
    },
    cancelSelect: () => {
      state.cancelled += 1
    },
    destination: () => state.open,
    ask: async (destination, { bytes, text }) => {
      asked.push({ key: destination.key, text, bytes: [...bytes] })

      return state.result
    },
    activeTeam: () => state.team,
    micBusy: () => state.busy,
    createVoice: (hooks) =>
      createDictationCapture({
        getUserMedia: async () => ({ getTracks: () => [track] }),
        createRecorder: (_, onData) => fakeRecorder(onData, 'voz'),
        transcribe: async () => 'O que significam estas duas linhas?',
        activeTeam: () => state.team,
        micBusy: () => state.busy,
        claimMic: async () => {
          state.held += 1

          return () => {
            state.held -= 1
          }
        },
        inBackground: () => false,
        maxMs: 300_000,
        setTimer: () => 0,
        clearTimer: () => {},
        ...hooks,
        ...voiceDeps,
      }),
    publish: (view) => views.push(view),
    allowScreen: () => {},
    raise: () => {
      state.raised += 1
    },
    now: () => 1_000,
    every: (run) => {
      state.tick = run

      return () => {
        state.tick = () => {}
      }
    },
    ...deps,
  })

  return { session, state, views, asked, track, last: () => views.at(-1) }
}

async function toPreview(s: ReturnType<typeof setup>) {
  await s.session.trigger()
  await s.session.trigger()
  await flush()
  const view = s.last()

  assert.equal(view?.kind, 'preview')

  return view as Extract<PanelView, { kind: 'preview' }>
}

test('frames, listens, previews and only then sends the picture with the question', async () => {
  const s = setup()

  await s.session.trigger()
  assert.equal(s.session.phase(), 'capturing_voice')
  assert.deepEqual(s.last(), {
    kind: 'listening',
    startedAt: 1_000,
    destination: 'Bot de Vendas',
  })
  await s.session.trigger()
  await flush()
  const view = s.last() as Extract<PanelView, { kind: 'preview' }>

  assert.equal(s.session.phase(), 'ready')
  assert.equal(view.text, 'O que significam estas duas linhas?')
  assert.equal(s.asked.length, 0)
  await s.session.act({ kind: 'send', text: 'E a linha 3?', revision: view.revision })
  assert.deepEqual(s.asked, [{ key: 'chat-1', text: 'E a linha 3?', bytes: [...picture()] }])
  assert.deepEqual(s.last(), { kind: 'notice', notice: 'sent' })
  assert.equal(s.session.phase(), 'idle')
  assert.equal(s.state.held, 0)
})

test('Esc on the frozen screen opens no microphone and leaves nothing behind', async () => {
  const s = setup()

  s.state.picked = { ok: false, reason: 'cancelled' }
  await s.session.trigger()
  assert.equal(s.session.phase(), 'idle')
  assert.equal(s.last(), null)
  assert.equal(s.state.held, 0)
})

test('cancelling at any step wipes the picture and sends nothing', async () => {
  for (const step of ['voice', 'preview']) {
    const s = setup()
    const bytes = picture()

    s.state.picked = { ok: true, bytes }
    if (step === 'preview') await toPreview(s)
    else await s.session.trigger()
    await s.session.act({ kind: 'cancel' })
    assert.deepEqual([...bytes], [0, 0, 0, 0], step)
    assert.equal(s.last(), null)
    assert.equal(s.track.stopped > 0, true)
    assert.equal(s.asked.length, 0)
  }
})

test('the dictation guards hold before the screen is read', async () => {
  const cases = [
    [{ busy: 'meeting' }, 'paused_for_meeting'],
    [{ busy: 'dictation' }, 'mic_busy'],
    [{ team: null }, 'no_team'],
    [{ open: null }, 'no_conversation'],
  ] as const

  for (const [patch, notice] of cases) {
    const s = setup()

    Object.assign(s.state, patch)
    await s.session.trigger()
    assert.deepEqual(s.last(), { kind: 'notice', notice })
    assert.equal(s.state.selections, 0)
  }
  const s = setup()

  await s.session.trigger(true)
  assert.deepEqual(s.last(), { kind: 'notice', notice: 'paused_for_meeting' })
})

test('changing teams drops the picture and the voice in every step', async () => {
  const listening = setup()
  const bytes = picture()

  listening.state.picked = { ok: true, bytes }
  await listening.session.trigger()
  listening.state.team = 'team-b'
  listening.state.tick()
  assert.deepEqual(listening.last(), { kind: 'notice', notice: 'team_changed' })
  assert.deepEqual([...bytes], [0, 0, 0, 0])

  const ready = setup()
  const view = await toPreview(ready)

  ready.state.team = 'team-b'
  await ready.session.act({ kind: 'send', text: view.text, revision: view.revision })
  assert.deepEqual(ready.last(), { kind: 'notice', notice: 'team_changed' })
  assert.equal(ready.asked.length, 0)

  let pick: (result: RegionResult) => void = () => {}
  const selecting = setup(
    {},
    {
      select: () =>
        new Promise((resolve) => {
          pick = resolve
        }),
    },
  )
  const pending = selecting.session.trigger()

  selecting.state.team = 'team-b'
  selecting.state.tick()
  assert.equal(selecting.state.cancelled, 1)
  const late = picture()

  pick({ ok: true, bytes: late })
  await pending
  assert.deepEqual([...late], [0, 0, 0, 0])
  assert.equal(selecting.session.phase(), 'idle')
  assert.equal(selecting.state.held, 0)
})

test('a refused microphone or a failed transcription discards the picture and says why', async () => {
  const cases = [
    [
      {
        getUserMedia: async () => {
          throw new Error('denied')
        },
      },
      'mic_unavailable',
    ],
    [
      {
        getUserMedia: async () => {
          throw new MicrophoneMissingError()
        },
      },
      'mic_missing',
    ],
    [{ claimMic: async () => null }, 'mic_busy'],
    [
      {
        transcribe: async () => {
          throw new Error('offline')
        },
      },
      'voice_failed',
    ],
  ] as const

  for (const [voice, notice] of cases) {
    const s = setup(voice)
    const bytes = picture()

    s.state.picked = { ok: true, bytes }
    await s.session.trigger()
    await s.session.trigger()
    await flush()
    if (notice.startsWith('mic_')) assert.equal(s.asked.length, 0)
    else assert.deepEqual(s.last(), { kind: 'notice', notice })
    assert.ok(s.views.some((view) => view?.kind === 'notice' && view.notice === notice))
    assert.deepEqual([...bytes], [0, 0, 0, 0])
  }
})

test('a denied or protected screen is explained and never opens the microphone', async () => {
  for (const reason of ['permission', 'protected', 'unsupported', 'failed'] as const) {
    const s = setup()

    s.state.picked = { ok: false, reason }
    await s.session.trigger()
    assert.deepEqual(s.last(), {
      kind: 'notice',
      notice: reason === 'failed' ? 'capture_failed' : reason,
    })
    assert.equal(s.state.held, 0)
  }
})

test('a meeting takes the microphone but leaves a finished preview alone', async () => {
  const listening = setup()

  await listening.session.trigger()
  listening.session.meetingStarting()
  assert.deepEqual(listening.last(), { kind: 'notice', notice: 'paused_for_meeting' })
  assert.equal(listening.state.held, 0)

  const ready = setup()

  await toPreview(ready)
  ready.session.meetingStarting()
  assert.equal(ready.session.phase(), 'ready')
})

test('silence still opens the preview, with an empty question to type', async () => {
  const s = setup({ transcribe: async () => '  ' })
  const view = await toPreview(s)

  assert.equal(view.text, '')
  assert.equal(s.asked.length, 0)
})

test('a send under another conversation name waits for the person to look again', async () => {
  const s = setup()
  const seen = await toPreview(s)

  s.state.open = { key: 'chat-2', label: 'Bot de Suporte' }
  await s.session.act({ kind: 'send', text: 'Oi', revision: seen.revision })
  const next = s.last() as Extract<PanelView, { kind: 'preview' }>

  assert.equal(s.asked.length, 0)
  assert.equal(next.destination, 'Bot de Suporte')
  assert.equal(next.problem, 'destination_changed')
  await s.session.act({ kind: 'send', text: 'Oi', revision: next.revision })
  assert.equal(s.asked[0]?.key, 'chat-2')
})

test('a failed send keeps the preview; one kept as a draft brings the app forward', async () => {
  let fail = true
  const s = setup(
    {},
    {
      ask: async () => {
        if (fail) throw new Error('offline')

        return 'draft'
      },
    },
  )
  const view = await toPreview(s)

  await s.session.act({ kind: 'send', text: 'Oi', revision: view.revision })
  const kept = s.last() as Extract<PanelView, { kind: 'preview' }>

  assert.equal(kept.problem, 'send_failed')
  assert.deepEqual([...kept.image], [...picture()])
  fail = false
  await s.session.act({ kind: 'send', text: 'Oi', revision: kept.revision })
  assert.deepEqual(s.last(), { kind: 'notice', notice: 'saved_draft' })
  assert.equal(s.state.raised, 1)
})

test('Esc or a team change while sending waits for the result and says it', async () => {
  for (const [outcome, expected] of [
    ['sent', { kind: 'notice', notice: 'sent' }],
    ['handed', { kind: 'notice', notice: 'handed' }],
    ['draft', { kind: 'notice', notice: 'saved_draft' }],
  ] as const) {
    let settle: (result: AskResult) => void = () => {}
    const s = setup(
      {},
      {
        ask: () =>
          new Promise((resolve) => {
            settle = resolve
          }),
      },
    )
    const view = await toPreview(s)
    const sending = s.session.act({ kind: 'send', text: 'Oi', revision: view.revision })

    await s.session.act({ kind: 'cancel' })
    s.state.team = 'team-b'
    s.state.tick()
    assert.equal(s.session.phase(), 'sending')
    assert.equal((s.last() as Extract<PanelView, { kind: 'preview' }>).sending, true)
    settle(outcome)
    await sending
    assert.deepEqual(s.last(), expected)
    assert.equal(s.session.phase(), 'idle')
  }
})

test('a team change that stops the send before it leaves discards the picture', async () => {
  const s = setup(
    {},
    {
      ask: async (_, __, current) => {
        s.state.team = 'team-b'
        assert.equal(current(), false)

        return 'moved'
      },
    },
  )
  const view = await toPreview(s)

  await s.session.act({ kind: 'send', text: 'Oi', revision: view.revision })
  s.state.tick()
  assert.deepEqual(s.last(), { kind: 'notice', notice: 'team_changed' })
  assert.equal(s.session.phase(), 'idle')
})
