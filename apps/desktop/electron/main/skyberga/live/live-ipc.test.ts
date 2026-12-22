// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  SKYBERGA_LIVE_IPC,
  VOICE_CONNECTION_PAYER,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveConfig, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { IpcMain, IpcMainInvokeEvent, WebContents } from 'electron'
import { createSkybergaLiveBridge } from '../../../preload-parts/skyberga-live.ts'
import { createLiveController } from './live-controller.ts'
import { registerLiveIpc } from './live-ipc.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'

const scope = { sessionId: 'live', generation: 3 } as const
const owner = { deviceId: 'd', userId: 'u', conversationId: 'c' }
const grant: SkybergaGrant = { ...scope, ...owner, mode: 'show' }
const config: LiveConfig = {
  provider: 'gemini_live',
  credentialSource: 'cloud',
  voiceEnabled: false,
  videoEnabled: true,
  maxFps: 1,
}
const start = { ...scope, type: 'startLive', config } as const
const offer = {
  offerId: 'offer-fixture',
  payer: VOICE_CONNECTION_PAYER,
  expiresAt: 1,
  maxDurationMs: 300_000,
} as const

test('only the trusted main frame receives Live IPC snapshots or runs commands', async (t) => {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const views: string[] = []
  const live = createLiveController({
    grant: () => grant,
    blocked: () => null,
    connect: async () => ({
      close() {},
      interrupt() {},
      mute() {},
      audio: () => true,
      frame: () => true,
    }),
    openAudio: async () => assert.fail('video-only should not open mic'),
    capture: async () => null,
    tool: async () => ({ ok: false, reason: 'failed' }) as const,
    cancelTools() {},
  })
  const frame = {
    url: 'app://./index.html',
    send: (channel: string, value: unknown) => {
      assert.equal(channel, SKYBERGA_LIVE_IPC.snapshot)
      assert.ok(value)
      views.push(channel)
    },
  }
  const sender = { isDestroyed: () => false, mainFrame: frame } as unknown as WebContents
  const allowed = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent
  const child = { sender, senderFrame: { ...frame } } as unknown as IpcMainInvokeEvent
  const ipc = {
    handle: (name: string, listener: (event: unknown, ...args: unknown[]) => unknown) =>
      handlers.set(name, listener),
    removeHandler: (name: string) => handlers.delete(name),
  } as unknown as Pick<IpcMain, 'handle' | 'removeHandler'>
  const off = registerLiveIpc(
    ipc,
    live,
    () => ({
      url: frame.url,
      owner: () => owner,
      approvalFocused: () => false,
    }),
    () => owner,
    () => [sender],
    async () => ({ saved: false }),
    undefined,
    undefined,
    async () => offer,
  )

  t.after(off)
  live.sync(scope)
  assert.equal(handlers.get(SKYBERGA_LIVE_IPC.getSnapshot)?.(child), null)
  const prepare = handlers.get(SKYBERGA_LIVE_IPC.prepareVoiceConnection)!

  assert.equal(await prepare(child, scope), null)
  assert.equal(await prepare(allowed, { ...scope, sdp: 'spurious' }), null)
  assert.deepEqual(await prepare(allowed, scope), offer)
  assert.deepEqual(await handlers.get(SKYBERGA_LIVE_IPC.command)?.(child, start), {
    ok: false,
    error: 'live_policy_denied',
  })
  assert.equal(
    ((await handlers.get(SKYBERGA_LIVE_IPC.command)?.(allowed, start)) as { ok: boolean }).ok,
    true,
  )
  assert.ok(views.length >= 3)
})

test('preload rejects wrong provider, stale replies and invalid snapshot payloads', async () => {
  let receive: ((event: unknown, data: unknown) => void) | undefined
  let value: unknown
  const ipc = {
    invoke: async () => value,
    on: (_: string, callback: NonNullable<typeof receive>) => {
      receive = callback
    },
    removeListener: () => {
      receive = undefined
    },
  }

  assert.equal(createSkybergaLiveBridge(ipc, false), null)
  const bridge = createSkybergaLiveBridge(ipc, true)!
  const snapshot = makeLiveSnapshot(
    scope,
    1,
    { ...config, provider: 'openai_realtime' },
    { connecting: false, speaking: false, muted: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )

  value = { ok: true, snapshot }
  assert.equal(await bridge.prepareVoiceConnection?.(scope), null)
  value = offer
  assert.deepEqual(await bridge.prepareVoiceConnection?.(scope), offer)
  value = { ...offer, credential: 'unexpected' }
  assert.equal(await bridge.prepareVoiceConnection?.(scope), null)
  value = { ok: true, snapshot }
  assert.deepEqual(await bridge.command(start), { ok: false, error: 'live_comm_error' })
  value = { ok: true, snapshot: { ...snapshot, generation: 2 } }
  assert.deepEqual(await bridge.command({ ...scope, type: 'stopLive' }), {
    ok: false,
    error: 'live_comm_error',
  })
  const events: unknown[] = []
  let unreadable = 0
  const stop = bridge.onUnreadable(() => {
    unreadable++
  })
  const off = bridge.onSnapshot((event) => events.push(event))

  receive?.({}, { ...snapshot, token: 'private' })
  assert.deepEqual(events, [])
  assert.equal(unreadable, 1)
  stop()
  await assert.rejects(bridge.getSnapshot())
  receive?.({}, snapshot)
  assert.deepEqual(events, [snapshot])
  off()
  assert.equal(receive, undefined)
})
