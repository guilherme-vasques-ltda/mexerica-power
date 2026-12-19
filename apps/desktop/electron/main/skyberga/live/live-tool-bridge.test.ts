// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIVE_TOOLS } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'
import { actionOutcome, createLiveToolBridge } from './live-tool-bridge.ts'

for (const tool of LIVE_TOOLS) {
  test(
    'Live routes ' + tool + ' to SessionController and binds execution to its grant',
    async () => {
      const write = tool === 'act' || tool === 'background'
      const grant: SkybergaGrant = {
        userId: 'owner',
        conversationId: 'chat',
        deviceId: 'mac',
        sessionId: 'session',
        generation: 1,
        mode: write ? tool : 'show',
      }
      const bounds = { x: 1, y: 1, width: 10, height: 10 }
      const snapshot = makeLiveSnapshot(
        grant,
        1,
        {
          provider: 'gemini_live',
          credentialSource: 'cloud',
          voiceEnabled: true,
          videoEnabled: false,
          maxFps: 0,
        },
        { speaking: false, muted: false, connecting: false, pause: null },
        { framesSent: 0, lastBargeInMs: 0 },
      )
      let allowAct = !write
      let generation = 1
      let calls = 0
      const bridge = createLiveToolBridge({
        context: () => ({
          grant: { ...grant, generation },
          allowAct,
          target: {
            appPid: 10,
            windowId: 20,
            appName: 'Test',
            redactedWindowTitle: null,
            snapshotId: 'main',
            bounds,
            scale: 1,
            displayId: 'screen',
            semantic: {
              role: 'AXWindow',
              redactedLabel: '',
              hierarchy: [],
              relativeBounds: bounds,
            },
          },
        }),
        submit: async (intent) => {
          assert.deepEqual(intent.grant, grant)
          assert.equal(intent.action, write ? 'click' : 'show')
          assert.equal(intent.target.windowId, 20)
          assert.equal(intent.target.semantic.redactedLabel, 'Save')
          calls++

          return { ok: true }
        },
      })
      const signal = new AbortController().signal
      const call = { id: 'tool-1', tool, input: { role: 'AXButton', label: 'Save' } }

      if (write)
        assert.deepEqual(await bridge(snapshot, grant, call, signal), {
          ok: false,
          reason: 'actions_disabled',
        })
      allowAct = true
      assert.deepEqual(await bridge(snapshot, grant, call, signal), { ok: true })
      assert.deepEqual(await bridge(snapshot, grant, call, signal), {
        ok: false,
        reason: 'already_handled',
      })
      assert.deepEqual(
        await bridge(
          snapshot,
          grant,
          { ...call, id: 'tool-2', input: { role: 'AXButton', label: 'Save', windowId: 200 } },
          signal,
        ),
        { ok: false, reason: 'invalid_request' },
      )
      generation++
      assert.deepEqual(await bridge(snapshot, grant, { ...call, id: 'stale' }, signal), {
        ok: false,
        reason: 'screen_unavailable',
      })
      assert.equal(calls, 1)
    },
  )
}

test('Live check reuses Phase 4 verification rules without generating input', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'show',
  }
  const bounds = { x: 1, y: 1, width: 100, height: 100 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: true,
      maxFps: 1,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 1, lastBargeInMs: 0 },
  )
  const target = {
    appPid: 10,
    windowId: 20,
    appName: 'Test',
    redactedWindowTitle: null,
    snapshotId: 'main',
    bounds,
    scale: 1,
    displayId: 'screen',
    semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
  }
  let submits = 0
  let evidence = {
    captureOk: true,
    treeTexts: ['Save', 'Cancel'] as readonly string[],
    afterModalOpen: false,
  }
  const bridge = createLiveToolBridge({
    context: () => ({ grant, allowAct: false, target }),
    submit: async () => {
      submits++

      return { ok: true }
    },
    verifyCheck: async () => evidence,
  })
  const signal = new AbortController().signal

  // Bare "Save" button without receipt is NEVER confirmed complete.
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c1', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: false, reason: 'not_found' },
  )
  // Visible receipt confirms Save check.
  evidence = { captureOk: true, treeTexts: ['Save', 'Saved'], afterModalOpen: false }
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c2', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: true },
  )
  // Unexpected modal dialog rejects check.
  evidence = { captureOk: true, treeTexts: ['Save', 'Saved'], afterModalOpen: true }
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c3', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: false, reason: 'not_found' },
  )
  // Capture failure rejects check.
  evidence = { captureOk: false, treeTexts: ['Saved'], afterModalOpen: false }
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c4', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: false, reason: 'not_found' },
  )
  // Strictly read-only: zero submit calls.
  assert.equal(submits, 0)
})

test('an act in a session that only shows is refused with show_mode, never sent', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'show',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  let submits = 0
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Test',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    submit: async () => {
      submits++

      return { ok: true }
    },
  })
  const signal = new AbortController().signal
  const call = { id: 'a1', tool: 'act' as const, input: { role: 'AXButton', label: 'Save' } }

  assert.deepEqual(await bridge(snapshot, grant, call, signal), { ok: false, reason: 'show_mode' })
  assert.equal(submits, 0)
})

test('a finished action becomes done or the closest plain reason', () => {
  assert.deepEqual(actionOutcome({ status: 'completed' }), { ok: true })
  const cases = {
    approval_expired: 'approval_expired',
    cancelled: 'cancelled',
    approval_invalid: 'cancelled',
    busy_human: 'person_busy',
    policy_denied: 'protected_app',
    forbidden_surface: 'protected_app',
    secure_input: 'protected_app',
    target_changed: 'target_changed',
    tap_lost: 'live_paused',
    stale_generation: 'live_paused',
    driver_error: 'failed',
    verification_failed: 'failed',
  } as const

  for (const [error, reason] of Object.entries(cases))
    assert.deepEqual(actionOutcome({ status: 'failed', error }), { ok: false, reason })
})
