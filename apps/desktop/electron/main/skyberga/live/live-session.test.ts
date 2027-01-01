// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { SkybergaSessionController } from '../../mexerica/skyberga/session-controller.ts'
import { createWork } from '../../mexerica/skyberga/work.ts'
import { createLiveController } from './live-controller.ts'
import type { LiveOptions } from './live-media.ts'
import { followSession } from './live-session.ts'

const owner = { deviceId: 'desk', userId: 'user', conversationId: 'chat' }
const config: LiveConfig = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: false,
  videoEnabled: true,
  maxFps: 1,
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

async function rig(t: TestContext, selected = config) {
  const calls = {
    ran: 0,
    opened: 0,
    closed: 0,
    previous: [] as (string | undefined)[],
    told: [] as string[],
  }
  let consent = true
  let password = false
  let link = true
  let handleOnOpen: string | null = null
  let provider: Parameters<LiveOptions['connect']>[2] | undefined
  const session = new SkybergaSessionController({
    enabled: () => true,
    blockingReason: () => (!link ? 'disconnected' : password ? 'secureInput' : null),
    captureGate: () => ({ kind: 'allowed', surface: { windowId: 1, appPid: 2, identity: 'w' } }),
    actionGate: () => ({ kind: 'allowed' }),
    observe: () => assert.fail('no action runs here'),
    dispatch: () => assert.fail('no action runs here'),
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop() {},
    startMode: () => 'act',
  })
  const live = createLiveController({
    grant: () => session.grant(),
    consent: () => consent,
    blocked: () =>
      session.snapshot(owner)?.state === 'paused_human' ? ('user_interrupted' as const) : null,
    connect: async (_config, _signal, events) => {
      calls.opened++
      calls.previous.push(events.previous)
      provider = events
      if (handleOnOpen) events.remember?.(handleOnOpen)

      return {
        audio: () => true,
        frame: () => true,
        tell: (text) => calls.told.push(text) > 0,
        mute() {},
        interrupt() {},
        close() {
          calls.closed++
        },
      }
    },
    openAudio: async () => ({ mute() {}, interrupt: async () => {}, close() {} }) as never,
    capture: async () => null,
    // A step stays in course, and ending it pauses the session, as in the app.
    tool: () => {
      calls.ran++

      return new Promise(() => {})
    },
    cancelTools(grant) {
      if (session.signalFor(grant)) session.revokeOnDisconnect()
    },
  })
  const work = createWork(session)

  session.subscribe(followSession(live, work))
  t.after(() => {
    work.dispose()
    live.dispose()
  })
  await session.command(owner, { type: 'start', conversationId: owner.conversationId })
  const { sessionId, generation } = session.grant()!
  const started = await live.command({ type: 'startLive', sessionId, generation, config: selected })

  assert.equal(started.ok, true)

  return {
    live,
    work,
    calls,
    state: () => live.snapshot()?.broadcast.state,
    comesBack: () => {
      const broadcast = live.snapshot()?.broadcast

      return broadcast?.state === 'live_paused' ? (broadcast.comesBack ?? null) : null
    },
    scope: () => ({
      sessionId: session.grant()!.sessionId,
      generation: session.grant()!.generation,
    }),
    remember: (handle: string | null) => provider?.remember?.(handle),
    /** The provider sends this handle in the same packet that says the connection is ready. */
    handleOnOpen(handle: string) {
      handleOnOpen = handle
    },
    call: (id: string) => provider?.tool({ id, tool: 'act', input: { action: 'click' } }),
    async step() {
      void provider?.tool({ id: 'step', tool: 'act', input: { action: 'click' } })
      await settle()
    },
    session: () => session.snapshot(owner)!,
    enterPassword() {
      password = true
      const { sessionId, generation } = session.grant()!

      session.handleGuardEvent({
        ...{ sessionId, generation, type: 'secureInput' },
        ...{ timestamp: 1, source: 'eventTap' },
      })
    },
    leavePassword() {
      password = false
      session.refreshResumeAvailability()
    },
    loseLink() {
      link = false
      session.revokeOnDisconnect()
    },
    async findLink() {
      link = true
      session.refreshResumeAvailability()
      await work.comeBack()
    },
    revoke() {
      consent = false
    },
    allow() {
      consent = true
    },
  }
}

test('Pause takes Live off the air at once and Continue brings it back by itself', async (t) => {
  const r = await rig(t)
  const from = performance.now()

  r.work.pause()
  assert.ok(performance.now() - from < 300)
  assert.equal(r.state(), 'live_paused')
  assert.equal(r.calls.closed, 1)
  await settle()
  assert.equal(r.calls.opened, 1, 'nothing opens while paused')
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.equal(r.calls.opened, 2)
  assert.equal(r.live.snapshot()?.broadcast.active, true)
})

test('an interruption that reaches Live before the session still comes back', async (t) => {
  const r = await rig(t)

  r.live.suspend('user_interrupted')
  r.work.pause()
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.equal(r.live.snapshot()?.broadcast.active, true)
})

async function passResumeDelay(t: TestContext) {
  t.mock.timers.tick(1100)
  await settle()
}

test('leaving a password field brings the session and Live back with no click', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = await rig(t)

  r.enterPassword()
  await settle()
  assert.equal(r.session().pauseReason, 'secureInput')
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'secure_input')
  await passResumeDelay(t)
  assert.equal(r.calls.opened, 1, 'nothing opens in the password field')
  r.leavePassword()
  await passResumeDelay(t)
  assert.equal(r.session().state, 'idle')
  assert.equal(r.live.snapshot()?.broadcast.active, true)
})

test('Live comes back when it saw the password field or the protected app first', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const first of ['secure_input', 'protected_app'] as const) {
    const r = await rig(t)

    r.live.suspend(first)
    r.enterPassword()
    await settle()
    assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'secure_input', first)
    assert.equal(r.comesBack(), 'screen', first)
    r.leavePassword()
    await passResumeDelay(t)
    assert.equal(r.session().state, 'idle', first)
    assert.equal(r.live.snapshot()?.broadcast.active, true, first)
  }
})

test('a lost connection brings Live back with the session, also around a password field', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  type Rig = Awaited<ReturnType<typeof rig>>
  const ways: Record<string, (r: Rig) => void> = {
    alone: (r) => r.loseLink(),
    'before the field': (r) => {
      r.loseLink()
      r.enterPassword()
    },
    'after the field': (r) => {
      r.enterPassword()
      r.loseLink()
    },
    'in a protected app': (r) => {
      r.live.suspend('protected_app')
      r.loseLink()
    },
  }

  for (const [name, away] of Object.entries(ways)) {
    const r = await rig(t)

    away(r)
    await passResumeDelay(t)
    assert.equal(r.calls.opened, 1, name)
    r.leavePassword()
    await passResumeDelay(t)
    assert.equal(r.calls.opened, 1, `${name}: nothing opens without the connection`)
    await r.findLink()
    await passResumeDelay(t)
    assert.equal(r.session().state, 'idle', name)
    assert.equal(r.live.snapshot()?.broadcast.active, true, name)
  }
})

test('a pause of the person outlasts a lost connection and a password field', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = await rig(t)

  r.work.pause()
  r.loseLink()
  r.enterPassword()
  r.leavePassword()
  await r.findLink()
  await passResumeDelay(t)
  assert.equal(r.session().state, 'paused_human')
  assert.equal(r.calls.opened, 1)
})

test('work cut by a password field, and a pause of the person, still wait for Continue', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const working = await rig(t)

  working.work.step('Writing')
  working.enterPassword()
  await settle()
  working.leavePassword()
  await passResumeDelay(t)
  assert.equal(working.session().state, 'paused_human')
  assert.equal(working.calls.opened, 1)

  const paused = await rig(t)

  paused.work.pause()
  paused.enterPassword()
  await settle()
  paused.leavePassword()
  await passResumeDelay(t)
  assert.equal(paused.session().state, 'paused_human')
  assert.equal(paused.calls.opened, 1)
})

test('Continue does not turn on a Live that was off or had stopped for its own reason', async (t) => {
  const off = await rig(t)

  await off.live.command({ ...off.scope(), type: 'stopLive' })
  off.work.pause()
  assert.equal(await off.work.resume(), true)
  await settle()
  assert.equal(off.calls.opened, 1)

  const capped = await rig(t)

  capped.live.suspend('cost_cap')
  capped.work.pause()
  assert.equal(await capped.work.resume(), true)
  await settle()
  assert.equal(capped.calls.opened, 1)
})

test('a cap raised during the pause opens nothing, and Continue does what the bar says', async (t) => {
  const r = await rig(t)

  r.live.suspend('cost_cap')
  r.work.pause()
  assert.equal(r.comesBack(), null)
  assert.ok((await r.live.command({ ...r.scope(), type: 'raiseCap', capMicroUsd: 1_000_000 })).ok)
  await settle()
  assert.equal(r.calls.opened, 1, 'the session is still paused')
  assert.notEqual(r.comesBack(), null, 'the bar says that Continue brings Live back')
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.equal(r.calls.opened, 2)
})

test('a Live turned off during the pause stays off', async (t) => {
  const r = await rig(t)

  r.work.pause()
  await r.live.command({ ...r.scope(), type: 'stopLive' })
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.equal(r.calls.opened, 1)
})

test('consent taken back during the pause keeps Live closed', async (t) => {
  const r = await rig(t)

  r.work.pause()
  r.revoke()
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.equal(r.calls.opened, 1)
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'consent_revoked')
})

test('the pause says whether Continue brings Live back, and that is what happens', async (t) => {
  for (const [before, back] of [
    [null, true],
    ['user_interrupted', true],
    ['cost_cap', false],
    ['provider_disconnected', false],
    ['secure_input', false],
    ['protected_app', false],
  ] as const) {
    const r = await rig(t)

    if (before) r.live.suspend(before)
    r.work.pause()
    await settle()
    assert.equal(r.comesBack(), back ? 'screen' : null, String(before))
    assert.equal(await r.work.resume(), true)
    await settle()
    assert.equal(r.live.snapshot()?.broadcast.active, back, String(before))
    assert.equal(r.comesBack(), null)
  }
})

test('only what comes back is named: a muted microphone stays muted', async (t) => {
  const both = { ...config, voiceEnabled: true }
  const open = await rig(t, both)

  open.work.pause()
  await settle()
  assert.equal(open.comesBack(), 'both')

  const muted = await rig(t, both)

  assert.equal((await muted.live.command({ ...muted.scope(), type: 'muteMic' })).ok, true)
  muted.work.pause()
  await settle()
  assert.equal(muted.comesBack(), 'screen')
  assert.equal(await muted.work.resume(), true)
  await settle()
  const broadcast = muted.live.snapshot()?.broadcast

  assert.equal(broadcast?.micLive, false)
  assert.equal(broadcast?.screenLive, true)
})

test('a muted Live with no screen stays muted after Continue, and opens nothing', async (t) => {
  const r = await rig(t, { ...config, voiceEnabled: true, videoEnabled: false, maxFps: 0 })

  assert.equal((await r.live.command({ ...r.scope(), type: 'muteMic' })).ok, true)
  r.live.suspend('user_interrupted')
  r.work.pause()
  await settle()
  assert.equal(r.comesBack(), null)
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.equal(r.calls.opened, 1)
  assert.equal(r.live.snapshot()?.broadcast.pausedReason, 'mic_muted')
})

test('a Live that stops by itself in the middle of a step stays off after Continue', async (t) => {
  for (const reason of [
    'consent_revoked',
    'cost_cap',
    'audio_failed',
    'provider_disconnected',
  ] as const) {
    const r = await rig(t)

    await r.step()
    r.live.suspend(reason)
    await settle()
    assert.equal(r.work.paused(), true, 'the step in course took the session with it')
    assert.equal(r.live.snapshot()?.broadcast.pausedReason, reason)
    assert.equal(r.comesBack(), null, reason)
    assert.equal(await r.work.resume(), true)
    await settle()
    assert.equal(r.calls.opened, 1, reason)
  }
})

test('a pause in the middle of a step still brings Live back', async (t) => {
  const r = await rig(t)

  await r.step()
  r.work.pause()
  await settle()
  assert.equal(r.comesBack(), 'screen')
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.equal(r.live.snapshot()?.broadcast.active, true)
})

test('Continue takes up the same conversation, and says nothing when no step was cut', async (t) => {
  const r = await rig(t)

  r.remember('h-1')
  r.remember('h-2')
  for (let i = 0; i < 2; i++) {
    r.work.pause()
    assert.equal(await r.work.resume(), true)
    await settle()
  }
  assert.deepEqual(r.calls.previous, [undefined, 'h-2', 'h-2'])
  assert.deepEqual(r.calls.told, [])
})

test('after a pause in the middle of a step the model is told to look before it repeats', async (t) => {
  const r = await rig(t)

  r.remember('h-1')
  await r.step()
  r.work.pause()
  await settle()
  assert.deepEqual(r.calls.told, [], 'nothing is said while paused')
  assert.equal(await r.work.resume(), true)
  await settle()
  assert.deepEqual(r.calls.previous, [undefined, 'h-1'])
  assert.equal(r.calls.told.length, 1)
  assert.match(r.calls.told[0]!, /may or may not have happened.*Never send or delete again/)
})

test('a conversation is never taken up after End Live, another setup, lost consent or a drop', async (t) => {
  const start = async (r: Awaited<ReturnType<typeof rig>>, selected = config) => {
    assert.equal(await r.work.resume(), true)
    await settle()
    const reply = await r.live.command({ ...r.scope(), type: 'startLive', config: selected })

    assert.equal(reply.ok, true)
    assert.equal(r.calls.previous.at(-1), undefined)
    assert.deepEqual(r.calls.told, [])
  }

  const ended = await rig(t)

  ended.remember('h-1')
  ended.work.pause()
  await ended.live.command({ ...ended.scope(), type: 'stopLive' })
  await start(ended)

  for (const reason of ['consent_revoked', 'provider_disconnected', 'screen_permission'] as const) {
    const r = await rig(t)

    r.remember('h-1')
    await r.step()
    r.live.suspend(reason)
    r.work.pause()
    await start(r)
  }

  const other = await rig(t)

  other.remember('h-1')
  other.live.suspend('cost_cap')
  other.work.pause()
  await start(other, { ...config, voiceEnabled: true })
})

test('the warning about a cut step survives a new handle, in its middle or with the connection', async (t) => {
  const early = await rig(t)

  early.remember('h-1')
  await early.step()
  early.handleOnOpen('h-2')
  early.work.pause()
  assert.equal(await early.work.resume(), true)
  await settle()
  assert.equal(early.calls.told.length, 1)

  const middle = await rig(t)

  await middle.step()
  middle.remember('h-1')
  middle.work.pause()
  assert.equal(await middle.work.resume(), true)
  await settle()
  assert.deepEqual(middle.calls.previous, [undefined, 'h-1'])
  assert.equal(middle.calls.told.length, 1)
})

test('a call from before the pause does not run again, unless the conversation is a new one', async (t) => {
  for (const kept of [true, false]) {
    const r = await rig(t)

    r.remember('h-1')
    await r.step()
    r.work.pause()
    assert.equal(await r.work.resume(), true)
    await settle()
    if (!kept) r.remember(null)
    const again = r.call('step')

    if (kept) assert.deepEqual(await again, { ok: false, reason: 'unconfirmed' })
    await settle()
    assert.equal(r.calls.ran, kept ? 1 : 2)
    void r.call('another')
    await settle()
    assert.equal(r.calls.ran, 2)
  }
})

test('consent that goes away during the pause drops the conversation, even if it comes back', async (t) => {
  for (const seen of ['setting', 'continue'] as const) {
    const r = await rig(t)

    r.remember('h-1')
    r.work.pause()
    r.revoke()
    if (seen === 'setting') {
      r.live.recheck()
      r.allow()
    }
    assert.equal(await r.work.resume(), true)
    await settle()
    r.allow()
    if (seen === 'continue') {
      const reply = await r.live.command({ ...r.scope(), type: 'startLive', config })

      assert.equal(reply.ok, true)
    }
    assert.deepEqual(r.calls.previous, [undefined, undefined], seen)
  }
})
