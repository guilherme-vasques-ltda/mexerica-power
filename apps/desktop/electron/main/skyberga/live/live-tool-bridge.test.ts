// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIVE_TOOLS } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'
import { createLiveToolBridge } from './live-tool-bridge.ts'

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

          return true
        },
      })
      const signal = new AbortController().signal
      const call = { id: 'tool-1', tool, input: { role: 'AXButton', label: 'Save' } }

      if (write) assert.equal(await bridge(snapshot, grant, call, signal), false)
      allowAct = true
      assert.equal(await bridge(snapshot, grant, call, signal), true)
      assert.equal(await bridge(snapshot, grant, call, signal), false)
      assert.equal(
        await bridge(
          snapshot,
          grant,
          { ...call, id: 'tool-2', input: { role: 'AXButton', label: 'Save', windowId: 200 } },
          signal,
        ),
        false,
      )
      generation++
      assert.equal(await bridge(snapshot, grant, { ...call, id: 'stale' }, signal), false)
      assert.equal(calls, 1)
    },
  )
}
