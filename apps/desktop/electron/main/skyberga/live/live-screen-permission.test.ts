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

function controller(
  options: {
    blocked: () => LivePauseReason | null
    capture: () => Promise<null>
  } & Partial<Parameters<typeof createLiveController>[0]>,
) {
  let connects = 0
  const live = createLiveController({
    grant: () => grant,
    connect: async () => {
      connects++

      return { audio: () => true, frame: () => true, mute() {}, interrupt() {}, close() {} }
    },
    openAudio: async () => {
      throw new Error('no microphone in this test')
    },
    tool: async () => ({ ok: false, reason: 'failed' }) as const,
    cancelTools() {},
    ...options,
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
  assert.ok(granted >= 1, String(granted))
  assert.equal(screen.missing(), false)
  screen.wait(false)
  const told = granted

  await sleep(20)
  assert.equal(granted, told)
})

test('a late "no" from macOS after a frame went out does not pause a working Live', async () => {
  let answer!: (allowed: boolean) => void
  const screen = createScreenPermission({
    probe: () =>
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    granted() {},
  })

  const asking = screen.ask()

  screen.frameSent()
  answer(false)
  await asking
  assert.equal(screen.missing(), false)
})

test('once the Screen Recording pause is over, the old "no" is forgotten', async () => {
  const screen = createScreenPermission({ probe: async () => false, granted() {}, waitMs: 5 })

  await screen.ask()
  screen.wait(true)
  assert.equal(screen.missing(), true)
  screen.wait(false)
  assert.equal(screen.missing(), false)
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

test('Live resumed after the grant keeps the microphone muted', async () => {
  let reason: LivePauseReason | null = null
  const devices: boolean[][] = []
  let chunks = 0
  const rig = controller({
    blocked: () => reason,
    capture: async () => null,
    connect: async () => ({
      audio: () => {
        chunks++

        return true
      },
      frame: () => true,
      mute() {},
      interrupt() {},
      close() {},
    }),
    openAudio: async () => {
      const mutes: boolean[] = []

      devices.push(mutes)

      return {
        play: () => true,
        interrupt: async () => {},
        close() {},
        mute: (on) => mutes.push(on),
      }
    },
  })
  const voice = { ...config, voiceEnabled: true }

  assert.equal((await rig.live.command({ ...scope, type: 'startLive', config: voice })).ok, true)
  await rig.live.command({ ...scope, type: 'muteMic' })
  reason = 'screen_permission'
  rig.live.suspend('screen_permission')
  reason = null
  rig.live.resume('screen_permission')
  await sleep(20)
  assert.equal(devices.length, 2)
  assert.deepEqual(devices[1], [true])
  assert.equal(rig.live.snapshot()?.broadcast.state, 'live_listening')
  assert.equal(rig.live.snapshot()?.broadcast.micLive, false)
  assert.equal(chunks, 0)
  rig.live.dispose()
})

test('a new generation while paused for the grant never resumes by itself', async () => {
  let current = grant
  let reason: LivePauseReason | null = 'screen_permission'
  const rig = controller({ blocked: () => reason, capture: async () => null, grant: () => current })

  await rig.live.command({ ...scope, type: 'startLive', config })
  assert.equal(rig.live.snapshot()?.broadcast.pausedReason, 'screen_permission')
  current = { ...grant, generation: 2, mode: 'show' }
  rig.live.sync({ sessionId: grant.sessionId, generation: 2 })
  reason = null
  rig.live.resume('screen_permission')
  await sleep(20)
  assert.equal(rig.connects(), 0)
  assert.equal(rig.live.snapshot()?.broadcast.pausedReason, 'window_lost')
  rig.live.dispose()
})

test('when the grant comes back but consent or the cap now stop Live, the pause says so', async () => {
  let allowed = true
  let reason: LivePauseReason | null = 'screen_permission'
  const rig = controller({
    blocked: () => reason,
    capture: async () => null,
    consent: () => allowed,
  })

  await rig.live.command({ ...scope, type: 'startLive', config })
  allowed = false
  reason = null
  rig.live.resume('screen_permission')
  await sleep(20)
  assert.equal(rig.connects(), 0)
  assert.equal(rig.live.snapshot()?.broadcast.pausedReason, 'consent_revoked')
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

test('failed frames ask macOS at most once per gap', async () => {
  let asked = 0
  let clock = 0
  const screen = createScreenPermission({
    probe: async () => {
      asked++

      return true
    },
    granted() {},
    gapMs: 1_000,
    now: () => clock,
  })

  for (let i = 0; i < 9; i++) screen.frameFailed()
  await sleep(0)
  assert.equal(asked, 1)
  clock = 1_000
  for (let i = 0; i < 3; i++) screen.frameFailed()
  await sleep(0)
  assert.equal(asked, 2)
})

test('a "no" asked while waiting and answered after the wait ended is old', async () => {
  let answer!: (allowed: boolean) => void
  const screen = createScreenPermission({
    probe: () =>
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    granted: () => assert.fail('the wait is over'),
    waitMs: 5,
  })

  screen.wait(true)
  const asking = screen.ask()

  screen.wait(false)
  answer(false)
  await asking
  assert.equal(screen.missing(), false)
})
