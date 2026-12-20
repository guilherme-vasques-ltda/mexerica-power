// Mexerica: Live and the macOS Screen Recording grant.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { test } from 'node:test'
import { LIVE_BARGE_IN_BUDGET_MS } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveConfig,
  LivePauseReason,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import { createLiveController } from './live-controller.ts'
import { createScreenPermission } from './live-screen-permission.ts'
import { LiveFault } from './live-transport.ts'

const grant: SkybergaGrant = {
  sessionId: 'screen-test',
  generation: 1,
  userId: 'u',
  deviceId: 'device',
  conversationId: 'chat',
  mode: 'act',
}
const scope = { sessionId: grant.sessionId, generation: grant.generation }
const config: LiveConfig = {
  provider: 'openai_realtime',
  credentialSource: 'byok',
  voiceEnabled: false,
  videoEnabled: true,
  maxFps: 1,
}

function controller(options: {
  blocked: () => LivePauseReason | null
  capture: () => Promise<null>
}) {
  let connects = 0
  const live = createLiveController({
    grant: () => grant,
    blocked: options.blocked,
    connect: async () => {
      connects++

      return { audio: () => true, frame: () => true, mute() {}, interrupt() {}, close() {} }
    },
    openAudio: async () => {
      throw new Error('no microphone in this test')
    },
    capture: options.capture,
    tool: async () => ({ ok: false, reason: 'failed' }) as const,
    cancelTools() {},
  })

  live.sync(scope)

  return { live, connects: () => connects }
}

test('macOS is asked again only after frames keep failing, and a sent frame clears the doubt', async () => {
  let asked = 0
  let allowed = false
  const screen = createScreenPermission({
    probe: async () => {
      asked++

      return allowed
    },
    granted: () => assert.fail('nothing waited for the grant'),
  })

  screen.frameFailed()
  screen.frameFailed()
  assert.equal(asked, 0)
  screen.frameFailed()
  await sleep(0)
  assert.equal(asked, 1)
  assert.equal(screen.missing(), true)
  allowed = true
  screen.frameSent()
  assert.equal(screen.missing(), false)
})

test('a probe that fails counts as no grant, never as a yes', async () => {
  const screen = createScreenPermission({
    probe: () => Promise.reject(new Error('helper missing')),
    granted() {},
  })

  await screen.ask()
  assert.equal(screen.missing(), true)
})

test('while paused for the grant, macOS is asked again and Live goes on once it is given', async () => {
  let allowed = false
  let granted = 0
  const screen = createScreenPermission({
    probe: async () => allowed,
    granted: () => granted++,
    waitMs: 5,
  })

  await screen.ask()
  screen.wait(true)
  await sleep(20)
  assert.equal(granted, 0)
  allowed = true
  await sleep(20)
  assert.equal(granted, 1)
  assert.equal(screen.missing(), false)
  screen.wait(false)
  await sleep(20)
  assert.equal(granted, 1)
})

test('Live paused for the Screen Recording grant starts again by itself, with the same config', async () => {
  let reason: LivePauseReason | null = 'screen_permission'
  const rig = controller({ blocked: () => reason, capture: async () => null })

  const first = await rig.live.command({ ...scope, type: 'startLive', config })

  assert.equal(first.ok, false)
  assert.equal(!first.ok && first.error, 'live_screen_unavailable')
  assert.equal(rig.live.snapshot()?.broadcast.pausedReason, 'screen_permission')
  // Another pause never resumes by this path.
  rig.live.resume('window_lost')
  assert.equal(rig.connects(), 0)
  reason = null
  rig.live.resume('screen_permission')
  await sleep(20)
  assert.equal(rig.connects(), 1)
  assert.equal(rig.live.snapshot()?.broadcast.state, 'live_listening')
  assert.deepEqual(rig.live.snapshot()?.config, {
    ...config,
    bargeInBudgetMs: LIVE_BARGE_IN_BUDGET_MS,
  })
  rig.live.dispose()
})

test('a frame that cannot be taken, or no window to see, never pauses Live', async () => {
  let frames = 0
  const rig = controller({
    blocked: () => null,
    capture: async () => {
      frames++
      if (frames % 2) throw new LiveFault('live_screen_unavailable')

      return null
    },
  })

  const reply = await rig.live.command({ ...scope, type: 'startLive', config })

  assert.equal(reply.ok, true)
  await sleep(1_300)
  assert.ok(frames >= 2, String(frames))
  assert.equal(rig.live.snapshot()?.broadcast.state, 'live_listening')
  assert.equal(rig.live.snapshot()?.broadcast.pausedReason, null)
  rig.live.dispose()
})
