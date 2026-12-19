// The Live side of the adapter over contract 1.4: what main says about Live is read again
// before the panel sees it, and anything this page cannot read is never taken as "live" nor as
// "off". Also the order of late answers, and the in-memory stand-in the demos use.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createV14Fixtures, FIXTURE_NOW } from '../../../../../packages/skyberga/src/fixtures.ts'
import {
  isLiveErrorFor,
  isLiveSnapshot,
  isLiveStartReplyFor,
  LIVE_ERRORS,
} from '../../../../../packages/skyberga/src/v1.4.ts'

import { guardLive, hasLiveBridge } from './live-bridge.ts'
import { createLiveTracker, isNewerLive } from './live-tracker.ts'
import { createMemoryLiveBridge } from './memory-live.ts'
import { createMemorySettingsBridge } from './memory-settings.ts'
import { resolveSkybergaPreloadApi } from './preload-adapter.ts'

import type { LiveCommand, LiveSnapshot } from './live-bridge.ts'

const v14 = createV14Fixtures(FIXTURE_NOW)
const { snapshots, commands, configs } = v14
const unsubscribe = () => null
const LOST = { ok: false, error: 'live_comm_error' }

/** Main's Live side as a preload could hand it over: it answers whatever the test tells it to. */
function raw(more: { read?: unknown; reply?: unknown; fail?: boolean } = {}) {
  const sent: unknown[] = []
  const listeners: ((next: unknown) => void)[] = []
  let offs = 0
  const off = () => {
    offs += 1
  }
  const live = {
    getSnapshot: () => (more.fail ? Promise.reject(new Error('gone')) : Promise.resolve(more.read)),
    command: (command: unknown) => {
      sent.push(command)

      return more.fail ? Promise.reject(new Error('gone')) : Promise.resolve(more.reply)
    },
    onSnapshot: (listener: (next: unknown) => void) => {
      listeners.push(listener)

      return off
    },
  }

  return {
    live,
    sent,
    push: (next: unknown) => listeners.forEach((l) => l(next)),
    offs: () => offs,
  }
}

const feedOf = (side: ReturnType<typeof raw>) => guardLive(side.live as never)
const preload = (live?: unknown) => ({
  mexericaSkyberga: {
    session: {
      getSnapshot: () => Promise.resolve(null),
      command: () => Promise.resolve({ ok: false, error: 'comm_error' }),
      onSnapshot: () => unsubscribe,
    },
    settings: createMemorySettingsBridge({ enabled: true }),
    getCropPreviewSrc: () => Promise.resolve(null),
    onFocusRequest: () => unsubscribe,
    ...(live === undefined ? {} : { live }),
  },
})
/** Snapshots a preload must never get past this page, each wrong in one way. */
const BROKEN: [string, unknown][] = [
  ['undefined', undefined],
  ['a word', 'live_listening'],
  [
    'listening with nothing live',
    {
      ...snapshots.listening,
      broadcast: { ...snapshots.listening.broadcast, micLive: false, screenLive: false },
    },
  ],
  [
    'off with a microphone live',
    {
      ...snapshots.off,
      broadcast: { ...snapshots.off.broadcast, micLive: true },
    },
  ],
  ['off that keeps a config', { ...snapshots.off, config: configs.gemini }],
  [
    'paused with no reason',
    {
      ...snapshots.protected_app,
      broadcast: { ...snapshots.protected_app.broadcast, pausedReason: null },
    },
  ],
  [
    'paused with a microphone live',
    {
      ...snapshots.protected_app,
      broadcast: { ...snapshots.protected_app.broadcast, micLive: true },
    },
  ],
  [
    'a provider the config did not choose',
    {
      ...snapshots.listening,
      broadcast: { ...snapshots.listening.broadcast, provider: 'openai_realtime' },
    },
  ],
  [
    'a screen the config does not allow',
    {
      ...snapshots.listening,
      config: { ...configs.gemini, videoEnabled: false, maxFps: 0 },
    },
  ],
  [
    'more than one frame per second',
    {
      ...snapshots.listening,
      config: { ...configs.gemini, maxFps: 2 },
    },
  ],
  ['a field the contract does not have', { ...snapshots.listening, apiKey: 'x' }],
  ['no revision', { ...snapshots.listening, revision: undefined }],
]

test('the fixtures of the contract are the snapshots this page reads', () => {
  for (const [name, snapshot] of Object.entries(snapshots))
    assert.equal(isLiveSnapshot(snapshot), true, name)
  for (const [name, broken] of BROKEN) assert.equal(isLiveSnapshot(broken), false, name)
})

test('Live exists only when the preload carries the whole Live bridge', () => {
  const whole = raw({ read: null })

  assert.equal(resolveSkybergaPreloadApi(preload())?.live, undefined)
  assert.equal(typeof resolveSkybergaPreloadApi(preload(whole.live))?.live?.command, 'function')
  for (const half of [
    null,
    {},
    'live',
    { getSnapshot: whole.live.getSnapshot },
    { ...whole.live, onSnapshot: 1 },
  ]) {
    const api = resolveSkybergaPreloadApi(preload(half))

    assert.equal(hasLiveBridge(half), false)
    // Half a Live bridge is no Live, and the rest of Skyberga stays as it was.
    assert.equal(api?.live, undefined)
    assert.equal(typeof api?.session.command, 'function')
    assert.equal(typeof api?.settings.load, 'function')
  }
})

test('a first read is a readable snapshot, no session, or a failure: never a guess', async () => {
  assert.equal(await feedOf(raw({ read: null })).getSnapshot(), null)
  for (const [name, snapshot] of Object.entries(snapshots))
    assert.deepEqual(await feedOf(raw({ read: snapshot })).getSnapshot(), snapshot, name)
  for (const [name, broken] of BROKEN)
    await assert.rejects(feedOf(raw({ read: broken })).getSnapshot(), TypeError, name)
  await assert.rejects(feedOf(raw({ fail: true })).getSnapshot())
})

test('a push this page cannot read never reaches the panel as a snapshot: it is reported', () => {
  const side = raw()
  const feed = feedOf(side)
  const heard: LiveSnapshot[] = []
  let unreadable = 0
  const off = feed.onSnapshot((next) => heard.push(next))
  const offUnreadable = feed.onUnreadable(() => {
    unreadable += 1
  })

  side.push(snapshots.listening)
  assert.deepEqual(heard, [snapshots.listening])
  assert.equal(unreadable, 0)
  for (const [, broken] of BROKEN) side.push(broken)
  assert.equal(heard.length, 1)
  assert.equal(unreadable, BROKEN.length)
  offUnreadable()
  side.push(null)
  assert.equal(unreadable, BROKEN.length)
  off()
  assert.equal(side.offs(), 1)
})

test('only the closed commands leave this page', async () => {
  const side = raw({ reply: { ok: true, snapshot: snapshots.listening } })
  const feed = feedOf(side)
  const bad: unknown[] = [
    { ...commands.interrupt, cause: 'timer' },
    { ...commands.start, config: { ...configs.gemini, maxFps: 2 } },
    { ...commands.start, config: { ...configs.gemini, voiceEnabled: false, videoEnabled: false } },
    { ...commands.start, config: { ...configs.gemini, provider: 'other' } },
    { ...commands.start, config: { ...configs.gemini, credentialSource: 'oauth' } },
    { ...commands.start, config: { ...configs.gemini, apiKey: 'x' } },
    { ...commands.stop, type: 'resumeLive' },
    { type: 'stopLive' },
  ]

  for (const command of bad) assert.deepEqual(await feed.command(command as LiveCommand), LOST)
  assert.equal(side.sent.length, 0)
  for (const command of Object.values(commands)) await feed.command(command)
  assert.deepEqual(side.sent, Object.values(commands))
})

test('a start counts only when main echoes the stream that was asked for', async () => {
  const started = snapshots.listening
  const reply = (snapshot: unknown) =>
    feedOf(raw({ reply: { ok: true, snapshot } })).command(commands.start)

  assert.equal(isLiveStartReplyFor(commands.start, { ok: true, snapshot: started }), true)
  assert.deepEqual(await reply(started), { ok: true, snapshot: started })
  assert.deepEqual(await reply(snapshots.connecting), { ok: true, snapshot: snapshots.connecting })
  const others: [string, unknown][] = [
    [
      'another provider',
      {
        ...started,
        config: { ...configs.gemini, provider: 'openai_realtime' },
        broadcast: { ...started.broadcast, provider: 'openai_realtime' },
      },
    ],
    ['another credential', { ...started, config: { ...configs.gemini, credentialSource: 'byok' } }],
    ['a screen that was not asked for', snapshots.openai],
    ['another session', { ...started, sessionId: 'someone-else' }],
    ['another generation', { ...started, generation: started.generation + 1 }],
    ['a stream that is off', snapshots.off],
  ]

  for (const [name, snapshot] of others) assert.deepEqual(await reply(snapshot), LOST, name)
  // Voice only was asked: an answer with the screen live is not the answer to it.
  const voiceOnly = {
    ...commands.start,
    config: { ...configs.gemini, videoEnabled: false, maxFps: 0 },
  }

  assert.deepEqual(
    await feedOf(raw({ reply: { ok: true, snapshot: started } })).command(voiceOnly),
    LOST,
  )
})

test('an answer this page cannot read, or none, is a lost connection and never a yes', async () => {
  const answers: unknown[] = [
    undefined,
    null,
    true,
    { ok: true },
    { ok: true, snapshot: BROKEN[2]?.[1] },
    { ok: false },
    { ok: false, error: 'switched_to_openai' },
    { ok: false, error: 'live_comm_error', snapshot: snapshots.listening },
    // The snapshot of another session is not the answer to this command.
    { ok: true, snapshot: snapshots.openai },
  ]

  for (const command of [
    commands.stop,
    commands.mute,
    commands.unmute,
    commands.interrupt,
    commands.start,
  ]) {
    for (const reply of answers)
      assert.deepEqual(await feedOf(raw({ reply })).command(command), LOST, JSON.stringify(reply))
    assert.deepEqual(await feedOf(raw({ fail: true })).command(command), LOST)
  }
})

const refusal = (command: LiveCommand, error: string) =>
  feedOf(raw({ reply: { ok: false, error } })).command(command)

test('every closed refusal of main arrives as main said it', async () => {
  assert.equal(LIVE_ERRORS.length, 21)
  for (const error of LIVE_ERRORS)
    assert.deepEqual(await refusal(commands.stop, error), { ok: false, error })
})

test('a start is never told about the key of a provider or credential it did not choose', async () => {
  const starts = [configs.gemini, configs.openai, { ...configs.gemini, credentialSource: 'byok' }]

  for (const config of starts) {
    const command = { ...commands.start, config } as LiveCommand

    for (const error of LIVE_ERRORS) {
      const fits = isLiveErrorFor(config as never, error)

      assert.deepEqual(
        await refusal(command, error),
        fits ? { ok: false, error } : LOST,
        `${config.provider}/${config.credentialSource}: ${error}`,
      )
    }
  }
  // Through Mexerica Cloud there is no key of the person's to be missing or refused.
  assert.deepEqual(await refusal(commands.start, 'gemini_live_missing_key'), LOST)
  assert.deepEqual(await refusal(commands.start, 'openai_realtime_disconnected'), LOST)
  assert.deepEqual(await refusal(commands.start, 'gemini_live_disconnected'), {
    ok: false,
    error: 'gemini_live_disconnected',
  })
})

test('a newer word is another stream, a higher generation, or a higher revision', () => {
  const { listening, speaking, barge_in: paused, openai } = snapshots

  assert.equal(isNewerLive(null, listening), true)
  assert.equal(isNewerLive(listening, speaking), true)
  assert.equal(isNewerLive(speaking, listening), false)
  assert.equal(isNewerLive(listening, listening), false)
  assert.equal(isNewerLive(speaking, paused), true)
  // A lower generation never wins, whatever its revision says.
  assert.equal(isNewerLive(paused, { ...speaking, revision: 99 }), false)
  assert.equal(isNewerLive(paused, openai), true)
})

test('a late read or a late answer never puts an old stream back', () => {
  const { listening, speaking, barge_in: paused, openai, off } = snapshots
  const tracker = createLiveTracker()
  const read = tracker.ask()

  assert.equal(read.stillNewest(), true)
  assert.equal(tracker.push(speaking), speaking)
  assert.equal(read.stillNewest(), false)
  // The read was asked before the push: its older snapshot does not come back.
  assert.equal(read.answer(listening), speaking)
  assert.equal(read.answer(null), speaking)
  // A stale push is dropped.
  assert.equal(tracker.push(listening), speaking)
  const mute = tracker.ask(speaking.sessionId)

  assert.equal(tracker.push(paused), paused)
  assert.equal(mute.answer({ ...speaking, revision: 9 }), paused)
  // An answer about another session is not this command's answer.
  assert.equal(tracker.ask(paused.sessionId).answer(openai), paused)
  // Another stream comes in by a read only when main said nothing newer since it was asked.
  const late = tracker.ask()

  tracker.push({ ...paused, revision: paused.revision + 1 })
  assert.equal(late.answer(openai)?.sessionId, paused.sessionId)
  assert.equal(tracker.ask().answer(openai), openai)
  assert.equal(tracker.push({ ...off, sessionId: 'next', revision: 1 })?.sessionId, 'next')
})

test('the stand-in moves the stream as main would, one valid snapshot at a time', async () => {
  const scope = { sessionId: 'live-demo', generation: 3 }
  const live = createMemoryLiveBridge(null, { now: () => FIXTURE_NOW, scope })
  const seen: LiveSnapshot[] = []
  const run = async (command: LiveCommand) => {
    const reply = await live.command(command)

    if (reply.ok) assert.equal(isLiveSnapshot(reply.snapshot), true, command.type)

    return reply
  }

  live.onSnapshot((next) => seen.push(next))
  assert.equal(await live.getSnapshot(), null)
  // Nothing to mute before there is a stream.
  assert.deepEqual(await run(commands.mute), { ok: false, error: 'live_policy_denied' })
  const started = await run(commands.start)

  assert.equal(isLiveStartReplyFor(commands.start, started), true)
  assert.equal(live.current()?.broadcast.state, 'live_listening')
  await run(commands.mute)
  assert.deepEqual(
    [live.current()?.broadcast.micLive, live.current()?.broadcast.screenLive],
    [false, true],
  )
  await run(commands.unmute)
  assert.equal(live.current()?.broadcast.micLive, true)
  // Interrupting silence changes nothing.
  await run(commands.interrupt)
  assert.equal(live.current()?.broadcast.state, 'live_listening')
  live.publish({ ...snapshots.speaking, revision: 20 })
  await run(commands.interrupt)
  assert.equal(live.current()?.broadcast.pausedReason, 'user_interrupted')
  assert.equal(live.current()?.generation, 3)
  live.publish({ ...snapshots.barge_in, generation: 4, revision: 22 })
  assert.equal(live.current()?.generation, 4)
  // The old generation is gone: a command still carrying it is refused.
  assert.deepEqual(await run(commands.stop), { ok: false, error: 'live_stale_generation' })
  assert.deepEqual(await run({ ...commands.unmute, generation: 4 }), {
    ok: false,
    error: 'live_policy_denied',
  })
  await run({ ...commands.stop, generation: 4 })
  assert.equal(live.current()?.broadcast.state, 'live_off')
  assert.equal(live.current()?.config, null)
  assert.ok(seen.every((snapshot) => isLiveSnapshot(snapshot)))
  const revisions = seen.map((snapshot) => snapshot.revision)

  assert.deepEqual(
    revisions,
    [...revisions].sort((a, b) => a - b),
  )
})

test('with voice only, muting leaves nothing on the air, and only unmuting lifts that pause', async () => {
  const scope = { sessionId: 'live-demo', generation: 3 }
  const live = createMemoryLiveBridge(null, { scope })
  const voice = { ...configs.gemini, videoEnabled: false, maxFps: 0 }

  await live.command({ ...commands.start, config: voice })
  await live.command(commands.mute)
  assert.equal(live.current()?.broadcast.pausedReason, 'mic_muted')
  assert.equal(live.current()?.broadcast.micLive, false)
  await live.command(commands.unmute)
  assert.equal(live.current()?.broadcast.state, 'live_listening')
  // A privacy pause is not lifted by unmuting.
  live.publish({ ...snapshots.secure_input, generation: 3, revision: 50, config: voice })
  assert.deepEqual(await live.command(commands.unmute), { ok: false, error: 'live_policy_denied' })
  assert.equal(live.current()?.broadcast.pausedReason, 'secure_input')
  const refusing = createMemoryLiveBridge(null, {
    scope,
    refuse: () => 'live_mic_permission_denied',
  })

  assert.deepEqual(await refusing.command(commands.start), {
    ok: false,
    error: 'live_mic_permission_denied',
  })
  assert.equal(refusing.current(), null)
})
