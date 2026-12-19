// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The whole Live loop with a stand-in provider: the person speaks, the model asks for one step,
// the bridge sends it to the session controller, and the model hears back what happened.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type {
  ActionIntent,
  LiveConfig,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import { createLiveController } from './live-controller.ts'
import { actionOutcome, createLiveToolBridge } from './live-tool-bridge.ts'
import type { Events, ToolOutcome } from './live-transport.ts'

const config: LiveConfig = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: false,
  maxFps: 0,
}
const bounds = { x: 1, y: 1, width: 100, height: 100 }
const target = {
  appPid: 10,
  windowId: 20,
  appName: 'Notes',
  redactedWindowTitle: null,
  snapshotId: 'front',
  bounds,
  scale: 1,
  displayId: 'screen',
  semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
}

function loop(options: {
  mode: SkybergaGrant['mode']
  allowAct: boolean
  run?: (intent: ActionIntent) => { status: 'completed' } | { status: 'failed'; error: string }
}) {
  const grant: SkybergaGrant = {
    userId: 'u',
    deviceId: 'mac',
    conversationId: 'chat',
    sessionId: 'session',
    generation: 2,
    mode: options.mode,
  }
  const scope = { sessionId: grant.sessionId, generation: grant.generation }
  const ran: ActionIntent[] = []
  let provider!: Events
  const bridge = createLiveToolBridge({
    context: () => ({ grant, allowAct: options.allowAct, target }),
    submit: async (intent) => {
      ran.push(intent)

      return actionOutcome(options.run?.(intent) ?? { status: 'completed' })
    },
  })
  const live = createLiveController({
    grant: () => grant,
    blocked: () => null,
    now: () => 0,
    connect: async (_, __, events) => {
      provider = events

      return { audio: () => true, frame: () => true, mute() {}, interrupt() {}, close() {} }
    },
    openAudio: async () => ({ play: () => true, async interrupt() {}, mute() {}, close() {} }),
    capture: async () => null,
    tool: bridge,
    cancelTools() {},
  })

  live.sync(scope)

  return {
    live,
    ran,
    start: () => live.command({ ...scope, type: 'startLive', config }),
    say: (id: string, input: object): Promise<ToolOutcome> =>
      provider.tool({ id, tool: 'act', input }),
  }
}

test('speaking "type hello in Subject" in an Act session types it and the model hears ok', async (t) => {
  const r = loop({ mode: 'act', allowAct: true })

  t.after(() => r.live.dispose())
  assert.ok((await r.start()).ok)
  assert.deepEqual(
    await r.say('c1', { role: 'AXTextField', label: 'Subject', action: 'type', text: 'hello' }),
    { ok: true },
  )
  assert.equal(r.ran.length, 1)
  assert.equal(r.ran[0]!.action, 'type_text')
  assert.deepEqual(r.ran[0]!.args, { text: 'hello' })
  assert.equal(r.ran[0]!.target.windowId, 20)
})

test('the model hears why nothing ran: acting off, session only shows, a declined approval', async (t) => {
  const off = loop({ mode: 'act', allowAct: false })
  const show = loop({ mode: 'show', allowAct: true })
  const declined = loop({
    mode: 'act',
    allowAct: true,
    run: () => ({ status: 'failed', error: 'cancelled' }),
  })

  t.after(() => [off, show, declined].forEach((r) => r.live.dispose()))
  for (const r of [off, show, declined]) assert.ok((await r.start()).ok)
  const click = { role: 'AXButton', label: 'Send' }

  assert.deepEqual(await off.say('c1', click), { ok: false, reason: 'actions_disabled' })
  assert.deepEqual(await show.say('c1', click), { ok: false, reason: 'show_mode' })
  assert.deepEqual(await declined.say('c1', click), { ok: false, reason: 'cancelled' })
  assert.equal(off.ran.length + show.ran.length, 0)
  assert.equal(declined.ran.length, 1)
})
