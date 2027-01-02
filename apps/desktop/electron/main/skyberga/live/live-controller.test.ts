// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isLiveSnapshot,
  isLiveStartReplyFor,
  LIVE_BARGE_IN_BUDGET_MS,
  LIVE_BARGE_IN_CAUSES,
  LIVE_ERRORS,
  LIVE_PROVIDERS,
  VOICE_CONNECTION_PAYER,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveConfig,
  LivePauseReason,
  LiveProvider,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import { createLiveController } from './live-controller.ts'
import { pauseError, startError } from './live-snapshot.ts'
import { AUDIO_PAUSES, LiveAudioFault } from './live-audio.ts'
import type { AudioEvents } from './live-audio.ts'
import { LiveFault } from './live-transport.ts'
import type { Events } from './live-transport.ts'

export const grant: SkybergaGrant = {
  sessionId: 'live-test',
  generation: 1,
  userId: 'u',
  deviceId: 'device',
  conversationId: 'chat',
  mode: 'show',
}
const scope = { sessionId: grant.sessionId, generation: grant.generation }
const config: LiveConfig = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: true,
  maxFps: 1,
}
const start = { ...scope, type: 'startLive', config } as const
const voiceConnectionStart = {
  ...start,
  config: {
    provider: 'openai_live',
    credentialSource: 'voice_connection',
    voiceEnabled: true,
    videoEnabled: false,
    maxFps: 0,
  },
} as const

function rig(params: Partial<Parameters<typeof createLiveController>[0]> = {}) {
  let clock = 0
  let reason: LivePauseReason | null = null
  let provider!: Events
  let input!: AudioEvents
  const calls = { chunks: 0, closed: 0, played: 0, cut: 0 }
  const live = createLiveController({
    grant: () => grant,
    blocked: () => reason,
    now: () => clock,
    connect: async (_, __, events) => {
      provider = events

      return {
        audio() {
          calls.chunks++

          return true
        },
        frame: () => true,
        mute() {},
        interrupt() {},
        close() {
          calls.closed++
        },
      }
    },
    openAudio: async (_, events) => {
      input = events

      return {
        play() {
          calls.played++

          return true
        },
        async interrupt() {
          calls.cut++
          clock += 8.25
        },
        mute() {},
        close() {
          calls.closed++
        },
      }
    },
    capture: async () => null,
    tool: async () => ({ ok: false, reason: 'failed' }) as const,
    cancelTools() {},
    ...params,
  })
  const observed: string[] = []
  let revision = 0

  live.subscribe((snapshot) => {
    assert.ok(isLiveSnapshot(snapshot))
    assert.ok(snapshot.revision > revision)
    revision = snapshot.revision
    observed.push(snapshot.broadcast.state)
  })
  live.sync(scope)

  return {
    live,
    calls,
    observed,
    provider: () => provider,
    input: () => input,
    block: (value: LivePauseReason) => {
      reason = value
    },
  }
}

test('voice connection uses no native PCM or screen and reopening after mute needs a new consent', async (t) => {
  const accepted: string[] = []
  let active = false
  const r = rig({
    consent: () => true,
    connect: async () => assert.fail('the keyed transport must not run'),
    openAudio: async () => assert.fail('direct WebRTC must not open the native PCM helper'),
    capture: async () => assert.fail('voice connection is audio only'),
    connectVoiceConnection: async (_, __, proof) => {
      assert.ok(!accepted.includes(proof.offerId))
      accepted.push(proof.offerId)

      return {
        directAudio: {
          activate() {
            active = true
          },
        },
        audio: () => false,
        frame: () => false,
        mute() {},
        interrupt() {},
        close() {
          active = false
        },
      }
    },
  })
  const proof = { offerId: 'first-fixture', payer: VOICE_CONNECTION_PAYER }

  t.after(r.live.dispose)
  assert.equal((await r.live.command(voiceConnectionStart)).ok, false)
  assert.equal(
    (await r.live.command({ ...voiceConnectionStart, voiceConnectionConsent: proof })).ok,
    true,
  )
  assert.equal(active, true)
  assert.equal((await r.live.command({ ...scope, type: 'muteMic' })).ok, true)
  assert.equal(active, false)
  assert.equal((await r.live.command({ ...scope, type: 'unmuteMic' })).ok, false)
  r.live.resume('mic_muted')
  assert.deepEqual(accepted, ['first-fixture'])
  assert.equal(
    (
      await r.live.command({
        ...scope,
        type: 'unmuteMic',
        voiceConnectionConsent: { ...proof, offerId: 'second-fixture' },
      })
    ).ok,
    true,
  )
  assert.equal(active, true)
  await r.live.command({ ...scope, type: 'stopLive' })
  assert.equal(active, false)
})

test('a voice connection without direct media closes without announcing Live or using native audio', async (t) => {
  const r = rig({
    connect: async () => assert.fail('the keyed transport must not run'),
    openAudio: async () => assert.fail('direct WebRTC must not open the native PCM helper'),
    connectVoiceConnection: async () => ({
      audio: () => false,
      frame: () => false,
      mute() {},
      interrupt() {},
      close: () => {
        r.calls.closed++
      },
    }),
  })

  t.after(r.live.dispose)
  assert.deepEqual(
    await r.live.command({
      ...voiceConnectionStart,
      voiceConnectionConsent: { offerId: 'missing-media-fixture', payer: VOICE_CONNECTION_PAYER },
    }),
    { ok: false, error: 'openai_live_disconnected' },
  )
  assert.equal(r.calls.closed, 1)
  assert.ok(!r.observed.includes('live_listening') && !r.observed.includes('live_speaking'))
})

test('a voice connection without microphone access pauses, so the panel can open the Mac setting', async (t) => {
  const r = rig({
    connectVoiceConnection: async () => {
      throw new LiveFault('live_mic_permission_denied')
    },
  })

  t.after(r.live.dispose)
  assert.deepEqual(
    await r.live.command({
      ...voiceConnectionStart,
      voiceConnectionConsent: { offerId: 'no-microphone-fixture', payer: VOICE_CONNECTION_PAYER },
    }),
    { ok: false, error: 'live_mic_permission_denied' },
  )
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'mic_permission')
})

test('Live publishes valid lifecycle snapshots, invalidates stale generations and gates mute', async (t) => {
  const r = rig()

  t.after(() => r.live.dispose())
  const reply = await r.live.command(start)

  assert.ok(isLiveStartReplyFor(start, reply) && reply.ok)
  assert.deepEqual(r.observed, ['live_off', 'live_connecting', 'live_listening'])
  const bytes = Uint8Array.of(42, 0)

  r.input().audio(bytes)
  assert.equal(r.calls.chunks, 1)
  assert.deepEqual([...bytes], [0, 0])
  assert.ok((await r.live.command({ ...scope, type: 'muteMic' })).ok)
  r.input().audio(Uint8Array.of(42, 0))
  assert.equal(r.calls.chunks, 1)
  assert.ok((await r.live.command({ ...scope, type: 'unmuteMic' })).ok)
  r.input().audio(Uint8Array.of(42, 0))
  assert.equal(r.calls.chunks, 2)
  r.live.sync({ ...scope, generation: 2 })
  assert.deepEqual(await r.live.command({ ...scope, type: 'stopLive' }), {
    ok: false,
    error: 'live_stale_generation',
  })
  assert.ok((await r.live.command({ ...scope, generation: 2, type: 'stopLive' })).ok)
  assert.equal(r.live.snapshot()?.broadcast.state, 'live_off')
})

for (const provider of LIVE_PROVIDERS) {
  test(`Live stops ${provider} in the order its transport requires`, async (t) => {
    const stopped: string[] = []
    const { live } = rig({
      connect: async (_, signal) => {
        signal.addEventListener('abort', () => stopped.push('abort'), { once: true })

        return {
          audio: () => true,
          frame: () => true,
          mute: () => undefined,
          interrupt: () => undefined,
          close() {
            stopped.push('transport')
          },
        }
      },
    })

    t.after(() => live.dispose())
    assert.ok(
      (await live.command({ ...start, config: { ...config, provider, videoEnabled: false } })).ok,
    )
    assert.ok((await live.command({ ...scope, type: 'stopLive' })).ok)
    assert.deepEqual(
      stopped,
      provider === 'gemini_duplex' ? ['transport', 'abort'] : ['abort', 'transport'],
    )
  })
}

for (const cause of LIVE_BARGE_IN_CAUSES) {
  test('barge-in cuts playback and measures the acknowledgment for ' + cause, async (t) => {
    const r = rig()

    t.after(() => r.live.dispose())
    await r.live.command(start)
    r.provider().audio(Uint8Array.of(3, 0))
    assert.equal(r.live.snapshot()?.broadcast.state, 'live_speaking')
    const result = await r.live.command({ ...scope, type: 'bargeIn', cause })

    assert.ok(result.ok)
    assert.equal(result.snapshot.broadcast.state, 'live_listening')
    assert.equal(result.snapshot.broadcast.lastBargeInMs, 8.25)
    assert.ok(result.snapshot.broadcast.lastBargeInMs < LIVE_BARGE_IN_BUDGET_MS)
    assert.equal(r.calls.cut, 1)
  })
}

for (const reason of [
  'protected_app',
  'secure_input',
  'window_lost',
  'provider_disconnected',
  'consent_revoked',
] as const) {
  test('Live pauses all broadcast on ' + reason + ' and wipes late media', async (t) => {
    const r = rig()

    t.after(() => r.live.dispose())
    await r.live.command(start)
    r.provider().audio(Uint8Array.of(3, 0))
    r.block(reason)
    const bytes = Uint8Array.of(42, 0)

    r.input().audio(bytes)
    const broadcast = r.live.snapshot()?.broadcast

    assert.equal(broadcast?.state, 'live_paused')
    assert.equal(broadcast.pausedReason, reason)
    assert.deepEqual(
      [broadcast.active, broadcast.micLive, broadcast.screenLive, broadcast.speaking],
      [false, false, false, false],
    )
    assert.deepEqual([...bytes], [0, 0])
    assert.equal(r.calls.chunks, 0)
    assert.equal(r.calls.closed, 2)
  })
}

for (const error of LIVE_ERRORS) {
  test('the closed Live error is valid for its start config: ' + error, async (t) => {
    const selected = {
      ...config,
      provider: (LIVE_PROVIDERS.find((each) => error.startsWith(each + '_')) ??
        'gemini_live') as LiveProvider,
      ...(error.startsWith('openai_live_') && { videoEnabled: false, maxFps: 0 }),
    }
    const r = rig({
      connect: async () => {
        throw new LiveFault(error)
      },
    })

    t.after(() => r.live.dispose())
    const request = { ...start, config: selected }
    const reply = await r.live.command(request)

    assert.deepEqual(reply, { ok: false, error })
    assert.ok(isLiveStartReplyFor(request, reply))
  })
}

test('local audio failures stop before connecting GPT-Live and diagnose the Mac only', async (t) => {
  for (const code of Object.keys(AUDIO_PAUSES) as (keyof typeof AUDIO_PAUSES)[]) {
    const r = rig({
      connect: async () => assert.fail('provider should not be contacted'),
      openAudio: async () => {
        throw new LiveAudioFault(code)
      },
    })

    t.after(() => r.live.dispose())
    const selected = { ...config, provider: 'openai_live', videoEnabled: false, maxFps: 0 }

    assert.deepEqual(await r.live.command({ ...start, config: selected }), {
      ok: false,
      error: code,
    })
    assert.deepEqual(r.observed, ['live_off', 'live_connecting', 'live_paused'])
    assert.equal(r.live.snapshot()?.broadcast.pausedReason, AUDIO_PAUSES[code])
    assert.equal(r.live.snapshot()?.broadcast.micLive, false)
  }
})

test('leaving a protected app or a password field brings Live back with no click', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  for (const place of ['protected_app', 'secure_input'] as const) {
    let here: LivePauseReason | null = null
    let opened = 0
    const r = rig({
      blocked: () => here,
      openAudio: async () => {
        opened++

        return { play: () => true, interrupt: async () => {}, mute() {}, close() {} }
      },
    })
    const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

    t.after(r.live.dispose)
    assert.ok((await r.live.command(start)).ok)
    here = place
    t.mock.timers.tick(100)
    assert.equal(r.live.snapshot()?.broadcast.pausedReason, place)
    t.mock.timers.tick(5000)
    here = null
    t.mock.timers.tick(500)
    here = place
    t.mock.timers.tick(250)
    here = null
    t.mock.timers.tick(750)
    await settle()
    assert.equal(opened, 1, 'passing through another window opens nothing')
    t.mock.timers.tick(250)
    await settle()
    assert.equal(opened, 2)
    assert.equal(r.live.snapshot()?.broadcast.active, true)
  }
})

test('after a protected app Live stays off when the person ended it, paused it or took consent back', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  for (const undo of ['end', 'pause', 'consent'] as const) {
    let here: LivePauseReason | null = null
    let allowed = true
    const r = rig({ blocked: () => here, consent: () => allowed })

    t.after(r.live.dispose)
    assert.ok((await r.live.command(start)).ok)
    here = 'protected_app'
    t.mock.timers.tick(100)
    if (undo === 'end') await r.live.command({ ...scope, type: 'stopLive' })
    if (undo === 'consent') allowed = false
    // The session paused by the person holds Live wherever they go.
    here = undo === 'pause' ? 'user_interrupted' : null
    t.mock.timers.tick(10_000)
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.equal(r.live.snapshot()?.broadcast.active, false, undo)
  }
})

test('a step from before a protected app is not taken up by itself', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const previous: (string | undefined)[] = []
  let here: LivePauseReason | null = null
  let events!: Events
  const r = rig({
    blocked: () => here,
    connect: async (_, __, next) => {
      events = next
      previous.push(next.previous)

      return { audio: () => true, frame: () => true, mute() {}, interrupt() {}, close() {} }
    },
  })

  t.after(r.live.dispose)
  assert.ok((await r.live.command(start)).ok)
  for (const acts of [false, true]) {
    events.remember!('talk')
    if (acts) await events.tool({ id: 'step', tool: 'act', input: { action: 'click' } })
    here = 'protected_app'
    t.mock.timers.tick(100)
    here = null
    t.mock.timers.tick(1000)
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  assert.deepEqual(previous, [undefined, 'talk', undefined])
})

test('a mic failure closes transport and late media cannot leak when explicitly continuing', async (t) => {
  const r = rig()

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  assert.ok((await r.live.command({ ...scope, type: 'muteMic' })).ok)
  const oldMic = r.input()
  const oldProvider = r.provider()

  oldMic.lost('mic_unavailable')
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'mic_unavailable')
  assert.equal(r.calls.closed, 2)
  assert.ok((await r.live.command(start)).ok)
  assert.equal(r.live.snapshot()?.broadcast.micLive, false)
  assert.equal(r.live.snapshot()?.broadcast.screenLive, true)
  assert.ok((await r.live.command({ ...scope, type: 'unmuteMic' })).ok)
  const lateMic = Uint8Array.of(1, 2)
  const lateReply = Uint8Array.of(3, 4)

  oldMic.audio(lateMic)
  oldProvider.audio(lateReply)
  oldMic.lost('audio_failed')
  assert.deepEqual([r.calls.chunks, r.calls.played], [0, 0])
  assert.deepEqual([...lateMic, ...lateReply], [0, 0, 0, 0])
  assert.equal(r.live.snapshot()?.broadcast.state, 'live_listening')
  r.input().audio(Uint8Array.of(5, 6))
  assert.equal(r.calls.chunks, 1)
})

test('a generic startup failure leaves Live off rather than claiming a dropped provider', async (t) => {
  let attempts = 0
  const r = rig({
    connect: async () => {
      if (++attempts === 1) throw new Error('test startup failed')

      return { audio: () => true, frame: () => true, mute() {}, interrupt() {}, close() {} }
    },
  })

  t.after(() => r.live.dispose())
  assert.deepEqual(await r.live.command(start), { ok: false, error: 'live_comm_error' })
  assert.equal(r.live.snapshot()?.broadcast.state, 'live_off')
  assert.equal(r.calls.closed, 1)
  assert.ok((await r.live.command(start)).ok)
  assert.equal(r.live.snapshot()?.broadcast.state, 'live_listening')
})

test('a voice-only Live paused by mute requires the explicit unmute command', async (t) => {
  const r = rig()
  const voice = { ...start, config: { ...config, videoEnabled: false, maxFps: 0 } }

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(voice)).ok)
  assert.ok((await r.live.command({ ...scope, type: 'muteMic' })).ok)
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'mic_muted')
  assert.equal((await r.live.command(voice)).ok, false)
  assert.ok((await r.live.command({ ...scope, type: 'unmuteMic' })).ok)
  assert.equal(r.live.snapshot()?.broadcast.micLive, true)
})

test('a failed mute command pauses without touching the closed provider', async (t) => {
  const r = rig({
    openAudio: async (_, events) => ({
      play: () => true,
      async interrupt() {},
      mute(value) {
        if (value) events.lost('audio_failed')
      },
      close() {},
    }),
    connect: async () => ({
      audio: () => true,
      frame: () => true,
      interrupt() {},
      mute: () => assert.fail('the provider was already closed'),
      close() {},
    }),
  })

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  assert.deepEqual(await r.live.command({ ...scope, type: 'muteMic' }), {
    ok: false,
    error: 'live_audio_failed',
  })
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'audio_failed')
})

test('revoking consent while muted prevents unmute from restarting a voice-only connection', async (t) => {
  const r = rig()

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command({ ...start, config: { ...config, videoEnabled: false } })).ok)
  await r.live.command({ ...scope, type: 'muteMic' })
  r.live.suspend('consent_revoked')
  assert.deepEqual(await r.live.command({ ...scope, type: 'unmuteMic' }), {
    ok: false,
    error: 'live_consent_revoked',
  })
  assert.equal(r.live.snapshot()?.broadcast.active, false)
})

test('old media, stale scopes and a delayed flush cannot change the next stream', async (t) => {
  let finish!: () => void
  const r = rig({
    openAudio: async () => ({
      play: () => true,
      interrupt: () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
      close() {},
      mute() {},
    }),
  })

  t.after(() => r.live.dispose())
  await r.live.command(start)
  const old = r.provider()

  old.audio(Uint8Array.of(1, 2))
  const flushing = r.live.interrupt()

  await r.live.command({ ...scope, type: 'stopLive' })
  await r.live.command(start)
  const current = r.live.snapshot()

  old.disconnected()
  old.audio(Uint8Array.of(1, 2))
  finish()
  await flushing
  assert.deepEqual(r.live.snapshot(), current)
  r.live.sync({ ...scope, generation: 4 })
  r.live.sync(scope)
  assert.equal(r.live.snapshot()?.generation, 4)
})

test('a late handshake is closed on revocation and cannot activate media', async (t) => {
  let handshaking!: () => void
  let ready!: () => void
  const handshake = new Promise<void>((resolve) => {
    handshaking = resolve
  })
  let closed = 0
  const r = rig({
    connect: async () => {
      await new Promise<void>((resolve) => {
        ready = resolve
        handshaking()
      })

      return {
        close: () => {
          closed++
        },
        audio: () => true,
        frame: () => true,
        interrupt() {},
        mute() {},
      }
    },
  })

  t.after(() => r.live.dispose())
  const pending = r.live.command(start)

  await handshake
  r.block('protected_app')
  r.live.recheck()
  ready()
  assert.equal((await pending).ok, false)
  assert.equal(closed, 1)
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'protected_app')
})

test('Live opens nothing when the look at the keyboard is refused', async (t) => {
  let opened = 0
  const open = async (): Promise<never> => {
    opened++
    throw new Error('opened')
  }
  const r = rig({ ready: async () => false, connect: open, openAudio: open })

  t.after(() => r.live.dispose())
  assert.equal((await r.live.command(start)).ok, false)
  assert.equal(opened, 0)
  assert.equal(r.live.snapshot()?.broadcast.active, false)
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'window_lost')
})

test('the meter shows time on the air and the estimated spend against the cap', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let clock = 0
  const r = rig({ now: () => clock, capCents: () => 100 })

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  clock += 60_000
  t.mock.timers.tick(1000)
  const { broadcast } = r.live.snapshot()!

  assert.equal(broadcast.state, 'live_listening')
  assert.equal(broadcast.liveMs, 60_000)
  assert.equal(broadcast.spentMicroUsd, 38_000)
  assert.equal(broadcast.capMicroUsd, 1_000_000)
})

test('reaching the cap ends the stream, and starting again in the session is refused', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let clock = 0
  let cap = 10
  const r = rig({ now: () => clock, capCents: () => cap })

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  clock += 2 * 60_000
  t.mock.timers.tick(1000)
  assert.equal(r.live.snapshot()?.broadcast.state, 'live_listening')
  clock += 60_000
  t.mock.timers.tick(1000)
  const paused = r.live.snapshot()!.broadcast

  assert.equal(paused.state, 'live_paused')
  assert.equal(paused.pausedReason, 'cost_cap')
  assert.equal(paused.micLive || paused.screenLive, false)
  assert.ok(r.calls.closed >= 2, 'the provider socket and the microphone are closed')
  const chunks = r.calls.chunks

  r.input().audio(Uint8Array.of(1, 0))
  assert.equal(r.calls.chunks, chunks, 'nothing more goes out')
  assert.deepEqual(await r.live.command(start), { ok: false, error: 'live_cost_cap' })
  assert.deepEqual(
    await r.live.command({ ...scope, type: 'unmuteMic' }),
    { ok: false, error: 'live_cost_cap' },
    'no other command turns it back on',
  )
  // Raising the cap is the person's choice, and lets the session go on.
  cap = 100
  assert.ok((await r.live.command(start)).ok)
})

test('a new Skyberga session starts the meter from zero', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let clock = 0
  const r = rig({ now: () => clock, capCents: () => 10 })

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  clock += 5 * 60_000
  t.mock.timers.tick(1000)
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'cost_cap')
  const next = { sessionId: 'live-next', generation: 1 }

  r.live.sync(next)
  assert.equal(r.live.snapshot()?.broadcast.spentMicroUsd, 0)
})

test('Duplex cuts audio and screen with reserve and rejects late counts from that stream', async (t) => {
  let clock = 0
  const r = rig({ now: () => clock, capCents: () => 10 })
  const duplex = { ...start, config: { ...config, provider: 'gemini_duplex' as const } }

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(duplex)).ok)
  const old = r.provider()

  clock = 12_000
  old.duplexUsage?.({ audioSeconds: 12, thought: 6000 }, false)
  const stopped = r.live.snapshot()?.broadcast

  assert.ok(stopped)
  assert.equal(stopped.pausedReason, 'cost_cap')
  assert.equal(stopped.micLive || stopped.screenLive, false)
  assert.equal(r.calls.closed, 2)
  assert.equal(stopped.spentMicroUsd, 63_000)
  old.duplexUsage?.({ audioSeconds: 90 }, true)
  r.input().audio(Uint8Array.of(1, 0))
  assert.equal(r.calls.chunks, 0)
  assert.equal(r.live.snapshot()?.broadcast.spentMicroUsd, stopped.spentMicroUsd)
  assert.deepEqual(await r.live.command(duplex), { ok: false, error: 'live_cost_cap' })
})

test('Duplex pauses for missing usage, not as a drop or a cap, and Live can go on', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let clock = 0
  const r = rig({ now: () => clock, capCents: () => 100 })
  const duplex = { ...start, config: { ...config, provider: 'gemini_duplex' as const } }

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(duplex)).ok)
  clock = 5_000
  r.provider().duplexUsage?.({ audioSeconds: 5 }, false)
  clock = 26_000
  t.mock.timers.tick(1000)
  const paused = r.live.snapshot()!.broadcast

  assert.equal(paused.pausedReason, 'usage_unavailable')
  assert.equal(paused.micLive || paused.screenLive, false)
  assert.equal(r.calls.closed, 2)
  assert.ok((paused.spentMicroUsd ?? 0) < (paused.capMicroUsd ?? 0))
  assert.deepEqual(await r.live.command({ ...scope, type: 'unmuteMic' }), {
    ok: false,
    error: 'live_usage_unavailable',
  })
  assert.ok((await r.live.command(duplex)).ok, 'continuing opens a new metered stream')
})

test('a start that fails on missing usage says so, never a safety rule or a drop', () => {
  const duplex = { ...config, provider: 'gemini_duplex' as const }

  assert.equal(startError(true, 'usage_unavailable', duplex), 'live_usage_unavailable')
  assert.equal(pauseError('usage_unavailable'), 'live_usage_unavailable')
  // The other answers stay as they were.
  assert.equal(startError(true, 'provider_disconnected', duplex), 'gemini_duplex_disconnected')
  assert.equal(startError(true, 'cost_cap', duplex), 'live_cost_cap')
  assert.equal(startError(false, 'usage_unavailable', duplex), 'live_stale_generation')
  assert.equal(startError(true, null, duplex), 'live_policy_denied')
})

test('Duplex settles at the final provider duration without changing the local clock', async (t) => {
  let clock = 0
  const r = rig({ now: () => clock })

  t.after(() => r.live.dispose())
  assert.ok(
    (
      await r.live.command({
        ...start,
        config: { ...config, provider: 'gemini_duplex' },
      })
    ).ok,
  )

  clock = 19_000
  r.provider().duplexUsage?.({ audioSeconds: 16 }, true)
  r.provider().disconnected()
  assert.equal(r.live.snapshot()?.broadcast.liveMs, 19_000)
  assert.equal(r.live.snapshot()?.broadcast.spentMicroUsd, 24_000)
})

test('steps asked for together run in order, a failure skips the ones behind it, and a tool while paused is live_paused', async (t) => {
  const releases: ((ok: boolean) => void)[] = []
  const ran: string[] = []
  const r = rig({
    tool: (_snapshot, _grant, { id }) =>
      new Promise((resolve) => {
        ran.push(id)
        releases.push((ok) => resolve(ok ? { ok: true } : { ok: false, reason: 'target_changed' }))
      }),
  })
  const settled = () => new Promise((resolve) => setImmediate(resolve))

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  const call = { id: 't1', tool: 'show' as const, input: {} }
  const [first, second, third] = ['t1', 't2', 't3'].map((id) => r.provider().tool({ ...call, id }))

  await settled()
  assert.deepEqual(ran, ['t1'])
  releases[0]!(true)
  assert.deepEqual(await first, { ok: true })
  await settled()
  assert.deepEqual(ran, ['t1', 't2'])
  releases[1]!(false)
  assert.deepEqual(await second, { ok: false, reason: 'target_changed' })
  assert.deepEqual(await third, { ok: false, reason: 'busy' })
  const next = r.provider().tool({ ...call, id: 't4' })

  await settled()
  assert.deepEqual(ran, ['t1', 't2', 't4'], 'the next request runs after a failure')
  releases[2]!(true)
  assert.deepEqual(await next, { ok: true })
  const queued = Array.from({ length: 9 }, (_, n) =>
    r.provider().tool({ ...call, id: 'q' + String(n) }),
  )

  assert.deepEqual(await queued[8], { ok: false, reason: 'busy' }, 'the line has a limit')
  r.block('window_lost')
  await settled()
  releases[3]!(true)
  assert.deepEqual(await queued[1], { ok: false, reason: 'live_paused' })
  assert.equal(ran.length, 4, 'nothing queued runs once Live paused')
  assert.deepEqual(await r.provider().tool({ ...call, id: 't5' }), {
    ok: false,
    reason: 'live_paused',
  })
})

test('a step not confirmed lets the next one run, except typing, whose text may be cut, and keys, which follow the focus', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let ran: string[] = []
  const r = rig({
    tool: async (_snapshot, _grant, { input }) => {
      const { action, sure } = input as { action: string; sure?: boolean }

      ran.push(action)

      return sure ? { ok: true } : { ok: false, reason: 'unconfirmed' }
    },
  })

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  const together = async (...inputs: { action: string; keys?: string; sure?: boolean }[]) => {
    ran = []
    const steps = Promise.all(
      inputs.map((input, n) => r.provider().tool({ id: 's' + String(n), tool: 'act', input })),
    )

    // Each action may wait for a fresh frame. Let its promise chain schedule the timer.
    for (const _input of inputs) {
      await new Promise<void>((resolve) => setImmediate(resolve))
      t.mock.timers.tick(1300)
    }
    await steps

    return ran
  }
  const all = { action: 'keys', keys: 'cmd+a' }
  const erase = { action: 'keys', keys: 'delete' }

  assert.deepEqual(await together({ action: 'click' }, { action: 'click' }), ['click', 'click'])
  assert.deepEqual(await together({ action: 'type' }, { action: 'click' }), ['type'])
  for (const action of ['click', 'right_click', 'scroll', 'type', 'open_app', 'switch_app'])
    assert.deepEqual(await together({ action }, all, erase), [action])
  assert.deepEqual(
    await together({ action: 'click' }, { action: 'window_scroll', sure: true }, all),
    ['click', 'window_scroll'],
    'a scroll in between proves nothing about the focus',
  )
  assert.deepEqual(await together({ action: 'click', sure: true }, all, erase), [
    'click',
    'keys',
    'keys',
  ])
  assert.deepEqual(await together({ action: 'window_scroll' }, all, erase), [
    'window_scroll',
    'keys',
    'keys',
  ])
  assert.deepEqual(await together(all), ['keys'], 'the hold ends with the steps asked together')
})

test('one yes raises the cap of this session one step, once, and puts Live back on the air', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let clock = 0
  const r = rig({ now: () => clock, capCents: () => 10 })
  const raise = (capMicroUsd: number) => r.live.command({ ...scope, type: 'raiseCap', capMicroUsd })
  const now = () => r.live.snapshot()!.broadcast

  t.after(() => r.live.dispose())
  assert.equal((await raise(100_000)).ok, false, 'nothing to raise with Live off')
  assert.ok((await r.live.command(start)).ok)
  clock += 3 * 60_000
  t.mock.timers.tick(1000)
  assert.equal(now().pausedReason, 'cost_cap', 'with no answer the cap stands')
  assert.ok((await raise(100_000)).ok)
  assert.deepEqual(await raise(100_000), { ok: false, error: 'live_policy_denied' })
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(now().state, 'live_listening')
  assert.equal(now().capMicroUsd, 1_100_000)
  assert.ok(now().spentMicroUsd! >= 100_000, 'what was spent still counts')
  clock += 30 * 60_000
  t.mock.timers.tick(1000)
  assert.equal(now().pausedReason, 'cost_cap', 'and the new cap holds too')
})

test('raising the cap on the air does not cut Live, and never passes the highest cap', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const r = rig({ capCents: () => 1900 })
  const raise = (capMicroUsd: number) => r.live.command({ ...scope, type: 'raiseCap', capMicroUsd })

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  const { closed } = r.calls

  assert.ok((await raise(19_000_000)).ok)
  assert.equal(r.live.snapshot()!.broadcast.state, 'live_listening')
  assert.equal(r.calls.closed, closed)
  assert.equal((await raise(20_000_000)).ok, false)
  assert.equal(r.live.snapshot()!.broadcast.capMicroUsd, 20_000_000)
})

test('a cap changed in Settings takes the place of what was allowed, and is never passed', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let cents = 100
  const r = rig({ capCents: () => cents })
  const raise = (capMicroUsd: number) => r.live.command({ ...scope, type: 'raiseCap', capMicroUsd })
  const cap = () => r.live.snapshot()!.broadcast.capMicroUsd

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  assert.ok((await raise(1_000_000)).ok)
  assert.equal(cap(), 2_000_000)
  cents = 2000
  assert.equal((await raise(21_000_000)).ok, false)
  assert.equal((await raise(20_000_000)).ok, false)
  t.mock.timers.tick(1000)
  assert.equal(cap(), 20_000_000)
  cents = 10
  t.mock.timers.tick(1000)
  assert.equal(cap(), 100_000)
})

test('raising the cap does not bring back a Live that stopped for another reason', async () => {
  for (const reason of [
    'user_interrupted',
    'provider_disconnected',
    'usage_unavailable',
  ] as const) {
    const r = rig({ capCents: () => 100 })

    assert.ok((await r.live.command(start)).ok)
    r.live.suspend(reason)
    const input = r.input()

    assert.ok((await r.live.command({ ...scope, type: 'raiseCap', capMicroUsd: 1_000_000 })).ok)
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.equal(r.input(), input, 'nothing opened again')
    assert.equal(r.live.snapshot()!.broadcast.pausedReason, reason)
    r.live.dispose()
  }
})

test('what was allowed over the cap ends with the session', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const r = rig({ capCents: () => 100 })

  t.after(() => r.live.dispose())
  assert.ok((await r.live.command(start)).ok)
  assert.ok((await r.live.command({ ...scope, type: 'raiseCap', capMicroUsd: 1_000_000 })).ok)
  r.live.sync({ sessionId: 'another', generation: 1 })
  assert.equal(r.live.snapshot()!.broadcast.capMicroUsd, 1_000_000)
})
