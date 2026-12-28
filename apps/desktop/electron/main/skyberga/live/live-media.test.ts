// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LIVE_FRAME_GATE } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { createLiveController } from './live-controller.ts'
import { toolDone } from './live-transport.ts'

import type { Events, ToolCall } from './live-transport.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'

const grant: SkybergaGrant = {
  sessionId: 'live-picture',
  generation: 1,
  userId: 'u',
  deviceId: 'device',
  conversationId: 'chat',
  mode: 'act',
}
const scope = { sessionId: grant.sessionId, generation: grant.generation }

async function rig(videoEnabled: boolean, { captureMs = 0, refuse = 0 } = {}) {
  const order: string[] = []
  let screen = 0
  let provider!: Events
  const live = createLiveController({
    grant: () => grant,
    blocked: () => null,
    connect: async (_, __, events) => {
      provider = events
      let refusals = refuse

      return {
        audio: () => true,
        frame: (picture) => {
          if (picture[0] !== 0 && refusals > 0) {
            refusals--

            return false
          }
          order.push('picture ' + String(picture[0]))

          return true
        },
        mute() {},
        interrupt() {},
        close() {},
      }
    },
    openAudio: async () => ({ play: () => true, async interrupt() {}, mute() {}, close() {} }),
    capture: async () => {
      // The picture shows the screen as it was when the capture began.
      const seen = screen

      if (captureMs) await new Promise((resolve) => setTimeout(resolve, captureMs))

      return {
        picture: Uint8Array.of(seen),
        grid: new Uint8Array(LIVE_FRAME_GATE.width * LIVE_FRAME_GATE.height * 4).fill(seen),
      }
    },
    tool: async () => {
      screen += 50

      return toolDone
    },
    cancelTools() {},
  })

  live.sync(scope)
  const reply = await live.command({
    ...scope,
    type: 'startLive',
    config: {
      provider: 'gemini_live',
      credentialSource: 'byok',
      voiceEnabled: true,
      videoEnabled,
      maxFps: videoEnabled ? 1 : 0,
    },
  })

  assert.ok(reply.ok)

  return {
    live,
    order,
    call: async (id: string, tool: ToolCall['tool']) => {
      const start = performance.now()

      assert.deepEqual(await provider.tool({ id, tool, input: {} }), toolDone)
      order.push('result ' + id)

      return performance.now() - start
    },
  }
}

test('the picture after a step reaches the model before the result of the step', async (t) => {
  const r = await rig(true)

  t.after(() => r.live.dispose())
  while (r.order.length === 0) await new Promise((resolve) => setTimeout(resolve, 10))
  await r.call('first', 'act')
  assert.deepEqual(r.order, ['picture 0', 'picture 50', 'result first'])
  await Promise.all([r.call('second', 'act'), r.call('third', 'act')])
  // Steps asked for together share the picture of how they left the screen.
  assert.deepEqual(r.order.slice(3), ['picture 150', 'result second', 'result third'])
})

test('a capture that began before the step does not release its result', async (t) => {
  const r = await rig(true, { captureMs: 200 })

  t.after(() => r.live.dispose())
  while (r.order.length === 0) await new Promise((resolve) => setTimeout(resolve, 10))
  // Past the one picture per second, the still screen is captured over and over.
  await new Promise((resolve) => setTimeout(resolve, 1100))
  await r.call('first', 'act')
  assert.deepEqual(r.order, ['picture 0', 'picture 50', 'result first'])
})

test('a refused picture does not release the result of the step', async (t) => {
  const r = await rig(true, { refuse: 1 })

  t.after(() => r.live.dispose())
  while (r.order.length === 0) await new Promise((resolve) => setTimeout(resolve, 10))
  await r.call('first', 'act')
  assert.deepEqual(r.order, ['picture 0', 'picture 50', 'result first'])
})

test('with no picture to send, or when only looking, the result does not wait', async (t) => {
  const voice = await rig(false)
  const seeing = await rig(true)

  t.after(() => [voice, seeing].forEach(({ live }) => live.dispose()))
  assert.ok((await voice.call('voice', 'act')) < 100)
  assert.ok((await seeing.call('look', 'find')) < 100)
})
