// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The fixed lock on Live keys and window scrolling, through the bridge, the direct steps and the
// real classification: only the native reads of the place, the page and the focus are stand-ins.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { liveDirectTool } from '../../mexerica/skyberga/live-actions.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'
import { createLiveToolBridge } from './live-tool-bridge.ts'
import type { AxFacts } from '../../mexerica/skyberga/confirm-policy.ts'
import type { Surface } from '../../mexerica/skyberga/safety-gate.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'

const grant: SkybergaGrant = {
  userId: 'owner',
  conversationId: 'chat',
  deviceId: 'mac',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
}
const notes: Surface = {
  appPid: 40,
  windowId: 41,
  identity: 'notes-41',
  bundleId: 'com.apple.Notes',
  appName: 'Notes',
  windowTitle: 'Groceries',
  category: 'ordinary',
  focused: true,
}
const chrome: Surface = {
  ...notes,
  appPid: 50,
  windowId: 51,
  identity: 'chrome-51',
  bundleId: 'com.google.Chrome',
  appName: 'Google Chrome',
  windowTitle: 'Order',
}
const field: AxFacts = { role: 'AXTextField', title: 'Message' }
const bounds = { x: 1, y: 1, width: 10, height: 10 }

function live(
  options: {
    surface?: Surface
    focus?: AxFacts | null
    page?: { url: string | null } | null
  } = {},
) {
  const surface = options.surface ?? notes
  const sent: unknown[] = []
  let submits = 0
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      target: {
        appPid: surface.appPid,
        windowId: surface.windowId,
        appName: surface.appName,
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
    direct: liveDirectTool({
      platform: 'darwin',
      moveFile: async () => 'failed',
      current: () => true,
      checkKey: () => ({ kind: 'allowed' }),
      checkCapture: () => ({ kind: 'allowed', surface }),
      checkOpen: () => ({ kind: 'allowed' }),
      surface: () => surface,
      focus: () => (options.focus === undefined ? field : options.focus),
      page: () => options.page ?? null,
      waited: async () => false,
      trace: async () => String(sent.length),
      written: async () => null,
      sendWindow: async (_grant, input) => {
        sent.push(input)

        return 'sent'
      },
      apps: {
        resolve: async () => null,
        resolveBundle: async () => null,
        running: async () => false,
        open: async () => {},
      },
      openExternal: async () => {},
    }),
  })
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
  let id = 0

  return {
    sent,
    submits: () => submits,
    call: (input: object) =>
      bridge(snapshot, grant, { id: `k${++id}`, tool: 'act', input }, new AbortController().signal),
  }
}

const locked = { ok: false, reason: 'locked' }
const enter = { action: 'keys', keys: 'return' }
const writes = [enter, { action: 'keys', keys: 'a' }, { action: 'keys', keys: 'cmd+v' }]
const scroll = { action: 'window_scroll', direction: 'down' }

async function assertLocked(options: Parameters<typeof live>[0], steps: object[]) {
  const r = live(options)

  for (const step of steps) assert.deepEqual(await r.call(step), locked, JSON.stringify(step))
  assert.deepEqual([r.sent.length, r.submits()], [0, 0])
}

test('a focused password field locks keys: secure role, or a password label', async () => {
  await assertLocked({ focus: { role: 'AXSecureTextField' } }, writes)
  await assertLocked({ focus: { role: 'AXTextField', label: 'Senha' } }, writes)
  await assertLocked({ focus: { role: 'AXTextField', description: 'Password' } }, writes)
})

test('a focused card field locks keys', async () => {
  await assertLocked({ focus: { role: 'AXTextField', label: 'Card number' } }, writes)
  await assertLocked({ focus: { role: 'AXTextField', title: 'Número do cartão' } }, writes)
  await assertLocked({ focus: { role: 'AXTextField', description: 'CVV' } }, writes)
})

test('a focused button that finishes a purchase locks keys, on any site', async () => {
  await assertLocked({ surface: chrome, focus: { role: 'AXButton', label: 'Finalizar compra' } }, [
    enter,
    { action: 'keys', keys: 'space' },
  ])
})

test('the Vault or a verification code locks keys, by window or by field', async () => {
  await assertLocked({ surface: { ...notes, windowTitle: 'Cofre' } }, writes)
  await assertLocked({ focus: { role: 'AXTextField', label: 'Verification code' } }, writes)
})

test('a payment domain in the supervised browser locks keys, and an unproven page too', async () => {
  for (const url of ['https://checkout.stripe.com/c/pay', 'https://www.paypal.com/checkout'])
    await assertLocked({ surface: chrome, page: { url } }, [...writes, scroll])
  await assertLocked({ surface: chrome, page: { url: null } }, [...writes, scroll])
})

test('with no classification of the focus, writing and navigation keys and scrolling are locked', async (t) => {
  let elapsed = 0

  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(performance, 'now', () => elapsed)
  const steps = [
    ...writes,
    { action: 'keys', keys: 'delete' },
    { action: 'keys', keys: 'tab' },
    { action: 'keys', keys: 'down' },
    scroll,
  ]
  const check = assertLocked({ focus: null }, steps)

  // Drive the 100 ms focus polls and their monotonic deadline together.
  for (let poll = 0; poll < steps.length * 15; poll++) {
    await new Promise<void>((resolve) => setImmediate(resolve))
    elapsed += 100
    t.mock.timers.tick(100)
  }
  await check
})

test('scrolling a payment window is locked, even on an ordinary control', async () => {
  await assertLocked({ surface: { ...notes, windowTitle: 'PayPal' } }, [scroll])
  await assertLocked(
    {
      surface: { ...notes, appName: 'Mercado Pago', bundleId: 'com.mercadopago.wallet' },
    },
    [scroll],
  )
})

test('the common case: Enter in an ordinary field is sent once, with no card', async () => {
  const r = live()

  assert.deepEqual(await r.call(enter), { ok: true })
  assert.deepEqual(r.sent, [{ action: 'live_keys', keys: 'return' }])
  assert.equal(r.submits(), 0)
  const page = live({ surface: chrome, page: { url: 'https://example.com/docs' } })

  assert.deepEqual(await page.call(scroll), { ok: true })
  assert.deepEqual(page.sent, [{ action: 'window_scroll', direction: 'down', amount: 3 }])
  const window = live({ focus: { role: 'AXWindow', title: 'Groceries' } })

  assert.deepEqual(await window.call(scroll), { ok: true })
  assert.equal(window.sent.length, 1)
})
