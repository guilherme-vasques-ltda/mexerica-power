// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { ActionIntent, OverlayTarget } from '../../../../../../packages/skyberga/src/v1.3.ts'

import { SkybergaSessionController } from './session-controller.ts'
import { createWork } from './work.ts'

import type { PauseReason, SessionDependencies } from './session-controller.ts'

const owner = { deviceId: 'desk', userId: 'user', conversationId: 'chat' }
const target: OverlayTarget = {
  windowId: 1,
  appPid: 2,
  displayId: 'display',
  bounds: { x: 0, y: 0, width: 800, height: 600 },
  scale: 2,
  snapshotId: 'initial',
  appName: 'Notes',
  redactedWindowTitle: null,
  semantic: {
    role: 'AXButton',
    redactedLabel: 'Send',
    hierarchy: [],
    relativeBounds: { x: 0, y: 0, width: 1, height: 1 },
  },
}
const live = new AbortController().signal
const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

async function rig(overrides: Partial<SessionDependencies> = {}, readyMs?: number) {
  let sent = 0
  const controller = new SkybergaSessionController({
    enabled: () => true,
    blockingReason: () => null,
    captureGate: () => ({
      kind: 'allowed',
      surface: { windowId: target.windowId, appPid: target.appPid, identity: 'window' },
    }),
    actionGate: () => ({ kind: 'allowed' }),
    observe: async (intent) => ({
      intent,
      elementToken: 'token',
      identity: 'window and control',
      geometryExpiresAt: performance.now() + 1000,
      redactedSummary: 'Click Send in Notes',
      lock: null,
    }),
    dispatch: async (_observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent++

      return 'verified'
    },
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop: () => {},
    startMode: () => 'act',
    ...overrides,
  })
  const work = createWork(controller, readyMs)

  await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
  const click = (grant = controller.grant()!) =>
    controller.run({
      requestId: 'click-' + String(sent),
      action: 'click',
      grant,
      target,
      args: { button: 'left' },
      browser: null,
    } satisfies ActionIntent)

  return { controller, work, click, sent: () => sent }
}

test('a running session goes on at once with the same screen', async () => {
  const r = await rig()
  const grant = r.controller.grant()!

  assert.deepEqual(await r.work.checkpoint(grant, live), {
    grant,
    lookAgain: false,
  })
})

test('no step starts after a pause, and the next one waits for Continue and looks again', async () => {
  const r = await rig()
  const grant = r.controller.grant()!
  let went = false

  assert.equal((await r.click()).status, 'completed')
  const from = performance.now()

  r.work.pause()
  assert.ok(performance.now() - from < 300)
  assert.equal(r.work.paused(), true)
  const next = r.work.checkpoint(grant, live).then((go) => {
    went = true

    return go
  })

  assert.equal((await r.click()).verification, 'not_dispatched')
  await tick()
  assert.equal(went, false)
  assert.equal(r.sent(), 1)
  assert.equal(await r.work.resume(), true)
  const go = await next

  assert.equal(go?.lookAgain, true)
  const old = await r.click(grant)

  assert.ok(old.status !== 'completed' && old.error === 'stale_generation')
  assert.equal((await r.click(go?.grant)).status, 'completed')
  assert.equal(r.sent(), 2)
})

test('a pause cuts the step in course and says it may have gone out', async () => {
  let release = () => {}
  const r = await rig({
    dispatch: async (_observation, _signal, beforeWrite) => {
      await beforeWrite()
      await new Promise<void>((resolve) => {
        release = resolve
      })

      return 'verified'
    },
  })
  const step = r.click()

  await tick()
  r.work.pause()
  const result = await step

  assert.equal(result.status, 'cancelled')
  assert.equal(result.uncertainExecution, true)
  release()
})

test('Continue waits for the executor of the paused step to be gone', async () => {
  let gone = (_ok: boolean) => {}
  const r = await rig({
    interrupt: () =>
      new Promise((resolve) => {
        gone = resolve
      }),
  })

  r.work.pause()
  const resumed = r.work.resume()

  await tick()
  assert.equal(r.work.paused(), true)
  gone(true)
  assert.equal(await resumed, true)
  assert.equal(r.work.paused(), false)
})

test('a new pause wins over a Continue that is still waiting', async () => {
  let gone = (_ok: boolean) => {}
  const r = await rig({
    interrupt: () =>
      new Promise((resolve) => {
        gone = resolve
      }),
  })

  r.work.pause()
  const resumed = r.work.resume()

  r.work.pause()
  gone(true)
  assert.equal(await resumed, false)
  assert.equal(r.work.paused(), true)
})

test('a pause from the panel or the keyboard also wins over a Continue that is still waiting', async () => {
  for (const by of ['panel', 'escape'] as const) {
    const gone: ((ok: boolean) => void)[] = []
    const r = await rig({ interrupt: () => new Promise((resolve) => gone.push(resolve)) })

    r.work.pause()
    const resumed = r.work.resume()

    if (by === 'panel')
      void r.controller.command(owner, {
        type: 'pause',
        sessionId: r.controller.grant()!.sessionId,
        generation: r.controller.grant()!.generation,
      })
    else
      r.controller.handleGuardEvent({
        type: 'escape',
        timestamp: 1,
        source: 'eventTap',
        sessionId: r.controller.grant()!.sessionId,
        generation: r.controller.grant()!.generation,
      })
    for (const settle of gone) settle(true)
    assert.equal(await resumed, false, by)
    assert.equal(r.work.paused(), true, by)
  }
})

test('a password field in focus keeps it paused', async () => {
  let reason: PauseReason | null = null
  const r = await rig({ blockingReason: () => reason }, 20)

  r.work.pause()
  reason = 'secureInput'
  r.controller.refreshResumeAvailability()
  assert.equal(await r.work.resume(), false)
  assert.equal(r.work.paused(), true)
})

test('what only a lost connection paused goes on by itself, as with Continue', async () => {
  let reason: PauseReason | null = null
  const r = await rig({ blockingReason: () => reason })
  const grant = r.controller.grant()!

  for (let drops = 0; drops < 2; drops++) {
    reason = 'disconnected'
    r.controller.revokeOnDisconnect()
    // The transport may tell the same loss more than once.
    r.controller.revokeOnDisconnect()
    await tick()
    assert.equal(await r.work.returned(1), false)
    const next = r.work.checkpoint(grant, live)
    const back = r.work.comeBack()

    await tick()
    assert.equal(r.work.paused(), true)
    const answer = r.work.returned(1000)

    reason = null
    r.controller.refreshResumeAvailability()
    await back
    assert.equal(await answer, true)
    assert.equal(r.work.paused(), false)
    const go = await next

    assert.equal(go?.lookAgain, true)
    assert.equal(go?.dropped, true)
  }
  assert.equal(r.controller.grant()?.mode, grant.mode)
})

test('a pause the person made before or during a lost connection waits for Continue', async () => {
  for (const when of ['before', 'during', 'panel'] as const) {
    let reason: PauseReason | null = null
    const r = await rig({ blockingReason: () => reason })

    const next = r.work.checkpoint(r.controller.grant()!, live)

    if (when === 'before') r.work.pause()
    reason = 'disconnected'
    r.controller.revokeOnDisconnect()
    if (when === 'during') r.work.pause()
    if (when === 'panel') {
      const { sessionId, generation } = r.controller.grant()!

      await r.controller.command(owner, { type: 'pause', sessionId, generation })
    }
    reason = null
    await tick()
    r.controller.refreshResumeAvailability()
    await r.work.comeBack()
    assert.equal(r.work.paused(), true, when)
    assert.equal(await r.work.returned(1), true, when)
    assert.equal(await r.work.resume(), true, when)
    assert.ok(await next)
  }
})

test('what is left of a deadline, almost never a whole number, is a time to wait', async () => {
  const r = await rig({ blockingReason: () => null })

  assert.equal(await r.work.returned(11_553.602600000002), true)
})

test('a session stopped while the connection is lost stays stopped', async () => {
  const r = await rig({ blockingReason: () => 'disconnected' })

  r.controller.revokeOnDisconnect()
  const back = r.work.comeBack()

  r.work.stop()
  await back
  assert.equal(r.controller.grant(), null)
})

test('Stop ends the work that a pause only holds', async () => {
  const r = await rig()
  const grant = r.controller.grant()!
  const signal = r.work.signal(grant.sessionId)!

  r.work.pause()
  assert.equal(signal.aborted, false)
  const waiting = r.work.checkpoint(grant, live)

  r.work.stop()
  assert.equal(await waiting, null)
  assert.equal(signal.aborted, true)
  assert.equal(r.work.signal(grant.sessionId), null)
  assert.equal(await r.work.resume(), false)
})

test('a request nobody answered stays on the bar while other work goes on', async () => {
  const lock = 'password' as const
  const timers: (() => void)[] = []
  const r = await rig({
    observe: async (intent) => ({
      intent,
      elementToken: 'token',
      identity: 'window and control',
      geometryExpiresAt: performance.now() + 1000,
      redactedSummary: 'Click Send in Notes',
      lock: intent.requestId === 'free' ? null : lock,
    }),
    setTimer: (work) => timers.push(work),
    clearTimer: () => {},
  })
  const run = (requestId: string) =>
    r.controller.run({
      requestId,
      action: 'click',
      grant: r.controller.grant()!,
      target,
      args: { button: 'left' },
      browser: null,
    })
  const first = run('password')

  await tick()
  assert.equal(r.work.activity().missed, false)
  timers.at(-1)!()
  assert.equal((await first).status, 'failed')
  assert.equal(r.work.activity().missed, true)
  assert.equal((await run('free')).status, 'completed')
  assert.equal(r.work.activity().missed, true)
  void run('password-again')
  await tick()
  assert.equal(r.work.activity().missed, false, 'the card itself takes its place')
  timers.at(-1)!()
  await tick()
  assert.ok(r.work.paused(), 'the second in a row pauses')
  assert.equal(await r.work.resume(), true)
  void run('password-once-more')
  await tick()
  timers.at(-1)!()
  await tick()
  assert.equal(r.work.activity().missed, true)
  const { sessionId, generation } = r.controller.grant()!
  const closed = await r.controller.command(owner, { type: 'resume', sessionId, generation })

  assert.ok(closed.ok)
  assert.equal(r.work.activity().missed, false, 'the person closed the notice')
  r.work.stop()
})

test('how a request ended stays through a pause and goes away with the next action', async () => {
  const r = await rig()
  const over = {
    over: true,
    goals: [{ action: 'message' as const, outcome: 'uncertain' as const }],
    yours: false,
  }
  const run = (requestId: string) =>
    r.controller.run({
      requestId,
      action: 'click',
      grant: r.controller.grant()!,
      target,
      args: { button: 'left' },
      browser: null,
    })

  r.work.job({ ...over, over: false })
  await run('its-own-step')
  assert.equal(r.work.activity().job?.over, false)
  r.work.job(over)
  r.work.pause()
  assert.equal(await r.work.resume(), true)
  assert.deepEqual(r.work.activity().job, over)
  await run('another-request')
  assert.equal(r.work.activity().job, null)
  r.work.job(over)
  r.work.stop()
  assert.equal(r.work.activity().job, null)
})

test('a step that gave up while paused does not run after Continue', async () => {
  const r = await rig()
  const gaveUp = new AbortController()

  r.work.pause()
  const waiting = r.work.checkpoint(r.controller.grant()!, gaveUp.signal)

  gaveUp.abort()
  assert.equal(await waiting, null)
})

test('the bar hears the step and what is needed, also across a pause', async () => {
  const r = await rig()
  const seen: unknown[] = []

  r.work.onActivity(() => seen.push(r.work.activity()))
  r.work.step('Scrolling', { hold: true })
  r.work.step('Scrolling', { hold: true })
  r.work.pause()
  assert.deepEqual(r.work.activity(), {
    step: 'Scrolling',
    needs: null,
    hold: true,
    missed: false,
    job: null,
  })
  assert.equal(await r.work.resume(), true)
  r.work.needs('Type the password')
  r.work.stop()
  assert.deepEqual(r.work.activity(), {
    step: null,
    needs: null,
    hold: false,
    missed: false,
    job: null,
  })
  assert.equal(seen.length, 3)
})

test('with the real session, an outside executor goes on only by Continue', async () => {
  const paths: [string, (r: Awaited<ReturnType<typeof rig>>) => unknown, string[]][] = [
    ['continue', (r) => r.work.resume(), ['stop', 'go']],
    ['stop', (r) => r.work.stop(), ['stop', 'end']],
    ['point', (r) => r.controller.beginPointing(), ['stop']],
    [
      'point and release',
      (r) => {
        r.controller.beginPointing()
        r.controller.endPointing()
      },
      ['stop'],
    ],
    ['connection lost', (r) => r.controller.revokeOnDisconnect(), ['stop']],
    ['close', (r) => r.work.dispose(), ['stop', 'end']],
    ['left alone', (r) => r.controller.shutdown(), ['stop', 'end']],
  ]

  for (const [name, leave, expected] of paths) {
    const r = await rig()
    const calls: string[] = []

    r.work.onHalt({
      stop: async () => void calls.push('stop'),
      go: () => void calls.push('go'),
      end: () => void calls.push('end'),
    })
    r.work.pause()
    await tick()
    assert.equal(r.work.halt(), 'stopped')
    await leave(r)
    await tick()
    assert.deepEqual(calls, expected, name)
  }
})

test('with the real session, every end without a pause ends the outside work too', async () => {
  const ends: [string, (r: Awaited<ReturnType<typeof rig>>) => unknown][] = [
    ['stop', (r) => r.work.stop()],
    ['left alone', (r) => r.controller.shutdown()],
    ['close', (r) => r.work.dispose()],
  ]

  for (const [name, leave] of ends) {
    const r = await rig()
    const calls: string[] = []

    assert.equal((await r.click()).status, 'completed')
    r.work.onHalt({
      stop: async () => void calls.push('stop'),
      go: () => void calls.push('go'),
      end: () => void calls.push('end'),
    })
    await leave(r)
    await tick()
    assert.deepEqual(calls, ['end'], name)
  }
})
