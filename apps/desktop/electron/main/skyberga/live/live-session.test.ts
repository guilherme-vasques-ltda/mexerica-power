// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { SkybergaSessionController } from '../../mexerica/skyberga/session-controller.ts'
import { createWork } from '../../mexerica/skyberga/work.ts'
import { createLiveController } from './live-controller.ts'
import { followSession } from './live-session.ts'

const owner = { deviceId: 'desk', userId: 'user', conversationId: 'chat' }
const config: LiveConfig = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: false,
  videoEnabled: true,
  maxFps: 1,
}
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 10))

async function rig(t: TestContext) {
  const calls = { opened: 0, closed: 0 }
  let consent = true
  const session = new SkybergaSessionController({
    enabled: () => true,
    blockingReason: () => null,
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
    blocked: () => null,
    connect: async () => {
      calls.opened++

      return {
        audio: () => true,
        frame: () => true,
        mute() {},
        interrupt() {},
        close() {
          calls.closed++
        },
      }
    },
    openAudio: async () => assert.fail('no voice here'),
    capture: async () => null,
    tool: async () => ({ ok: true }),
    cancelTools() {},
  })
  const work = createWork(session)

  session.subscribe(followSession(live))
  t.after(() => {
    work.dispose()
    live.dispose()
  })
  await session.command(owner, { type: 'start', conversationId: owner.conversationId })
  const { sessionId, generation } = session.grant()!
  const started = await live.command({ type: 'startLive', sessionId, generation, config })

  assert.equal(started.ok, true)

  return {
    live,
    work,
    calls,
    state: () => live.snapshot()?.broadcast.state,
    scope: () => ({
      sessionId: session.grant()!.sessionId,
      generation: session.grant()!.generation,
    }),
    revoke() {
      consent = false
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
