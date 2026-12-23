/* eslint max-lines: ["error", 340] -- One small Mac, whole, for the tests that cross several apps. */
// A small Mac made of data, for the tests that cross several apps: a site with a form, a chat and a
// note. The session, the locks, the resolver and the steps under test are the real ones.
import { createActionRunner } from './action-runner.ts'
import { createAxResolver } from './ax-resolver.ts'
import { createLiveDirect } from './live-actions.ts'
import { createHold } from './hold.ts'
import { SkybergaSessionController } from './session-controller.ts'
import { createStepHands } from './step-hands.ts'
import { createStepWork } from './step-work.ts'
import { createWork } from './work.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'

import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { AxSnapshot } from './ax-resolver.ts'
import type { CaptureAdmission, Surface } from './safety-gate.ts'
import type { SessionDependencies } from './session-controller.ts'

export type FakeControl = {
  role: string
  label?: string
  /** What was typed into it. */
  value?: string
  /** The control that holds it, by position in the window. */
  inside?: number
  press?: (mac: FakeMac) => void
}
export type FakeWindow = {
  pid: number
  id: number
  app: string
  bundle: string
  title: string
  controls: FakeControl[]
  /** What a key, or `scroll`, does here. */
  key?: (mac: FakeMac, key: string) => void
}
export type FakeMac = {
  windows: Record<string, FakeWindow>
  /** The app in front, or null for the empty desk. */
  front: string | null
  /** What really left this Mac: forms and messages sent. */
  sent: string[]
  /** Every action that reached a window. */
  acted: string[]
  readMs: number
  actMs: number
  /** Times spent reading and acting, in milliseconds. */
  spent: { read: number; act: number }
  /** The next actions that land without anything on the screen showing it. */
  silent: number
}

const frame = { x: 0, y: 0, width: 800, height: 600 }
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function fakeMac(): FakeMac {
  const window = (pid: number, app: string, bundle: string, controls: FakeControl[]) => ({
    pid,
    id: pid * 10,
    app,
    bundle,
    title: app,
    controls,
  })
  const text = (mac: FakeMac, app: string, at: number) =>
    mac.windows[app]?.controls[at]?.value ?? ''

  return {
    windows: {
      Safari: window(10, 'Safari', 'com.apple.Safari', [
        { role: 'AXTextField', label: 'Name' },
        { role: 'AXTextField', label: 'Email' },
        {
          role: 'AXButton',
          label: 'Send form',
          press: (mac) => {
            mac.sent.push('form:' + text(mac, 'Safari', 0) + ':' + text(mac, 'Safari', 1))
            mac.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Received' })
          },
        },
      ]),
      Messenger: window(20, 'Messenger', 'test.messenger', [
        { role: 'AXTextField', label: 'Message' },
        {
          role: 'AXButton',
          label: 'Deliver',
          press: (mac) => {
            mac.sent.push('message:' + text(mac, 'Messenger', 0))
            mac.windows.Messenger!.controls[0]!.value = ''
            mac.windows.Messenger!.controls.push({ role: 'AXStaticText', label: 'Delivered' })
          },
        },
      ]),
      Notes: window(30, 'Notes', 'com.apple.Notes', [{ role: 'AXTextArea' }]),
    },
    front: null,
    sent: [],
    acted: [],
    readMs: 0,
    actMs: 0,
    spent: { read: 0, act: 0 },
    silent: 0,
  }
}

/** `holdMs`: how long the countdown before a send lasts here. */
export async function fakeSession(
  mac: FakeMac,
  { holdMs = 5, ...overrides }: Partial<SessionDependencies> & { holdMs?: number } = {},
) {
  const owner = { deviceId: 'mac', userId: 'person', conversationId: 'chat' }
  let reads = 0
  const surface = (): Surface | null => {
    const window = mac.front === null ? null : mac.windows[mac.front]

    return window
      ? {
          appPid: window.pid,
          windowId: window.id,
          identity: 'window-' + String(window.id),
          bundleId: window.bundle,
          appName: window.app,
          windowTitle: window.title,
          category: 'ordinary',
          focused: true,
        }
      : null
  }
  const checkCapture = (): CaptureAdmission => {
    const front = surface()

    // The real gate answers this when macOS reports no window in front.
    return front ? { kind: 'allowed', surface: front } : { kind: 'comm_error' }
  }
  const snapshot = async (): Promise<AxSnapshot | null> => {
    const start = performance.now()

    if (mac.readMs) await pause(mac.readMs)
    mac.spent.read += performance.now() - start
    const window = mac.front === null ? null : mac.windows[mac.front]

    if (!window) return null
    const id = 'read-' + String(++reads)

    return {
      snapshot_id: id,
      observedAt: performance.now(),
      pid: window.pid,
      window_id: window.id,
      frontmost: true,
      surfaceIdentity: 'window-' + String(window.id),
      windowFrame: frame,
      displayId: 'display',
      scale: 2,
      appName: window.app,
      windowTitle: window.title,
      nodes: window.controls.map(({ role, label, inside }, index) => ({
        index,
        parent_index: inside ?? null,
        depth: inside === undefined ? 0 : 1,
        role,
        label,
        frame: { x: 10, y: 10 + index * 30, width: 200, height: 20 },
        element_token: id + ':' + String(index),
      })),
    }
  }
  const act = async (what: string, effect: () => void) => {
    const start = performance.now()

    if (mac.actMs) await pause(mac.actMs)
    mac.acted.push(what)
    effect()
    mac.spent.act += performance.now() - start
  }
  const runner = createActionRunner({
    browser: {} as never,
    current: () => true,
    admit: () => ({ kind: 'allowed' }),
    resolver: createAxResolver(async () => ({ ok: false, reason: 'consent_required' })),
    front: () => surface(),
    snapshot,
    highlight: async () => () => true,
    describeSensitiveAction: () => 'Type in the window',
    prepare: async (intent, call) => {
      const window = Object.values(mac.windows).find(({ id }) => id === intent.target.windowId)
      const control = window?.controls[Number(String(call.args.element_token).split(':')[1])]

      if (!window || !control) return null
      const typed = intent.action === 'type_text'
      let silent = false

      return {
        child: {} as ChildProcessWithoutNullStreams,
        write: () =>
          act(window.app + ':' + intent.action + ':' + (control.label ?? ''), () => {
            if (typed) control.value = intent.args.text
            else control.press?.(mac)
            silent = mac.silent > 0
            if (silent) mac.silent--
          }),
        verify: async () => ({
          verification: typed && !silent ? 'verified' : 'unknown',
          evidence: {
            verified: typed && !silent,
            via: typed ? 'ax-value' : 'ax-press',
            observedSummary: typed && !silent ? 'value_changed' : 'no_change',
          },
        }),
        discard() {},
      }
    },
  })
  const controller = new SkybergaSessionController({
    enabled: () => true,
    show: async () => () => true,
    blockingReason: () => null,
    captureGate: () => checkCapture(),
    actionGate: (intent) =>
      surface()?.windowId === intent.target.windowId
        ? { kind: 'allowed' }
        : { kind: 'policy_denied', status: 403 },
    resolve: (intent, signal) => runner.resolve(intent, signal),
    observe: (intent, signal) => runner.observe(intent, signal),
    confirm: (observed, signal) => runner.confirm(observed, signal),
    dispatch: async (observed, signal, beforeWrite) => {
      const prepared = await runner.prepareDispatch(observed, signal)

      return prepared && beforeWrite(prepared.canWrite) ? prepared.send() : 'not_dispatched'
    },
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop: () => {},
    startMode: () => 'act',
    ...overrides,
  })

  await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
  const open = (bundle: string) =>
    act('open:' + bundle, () => {
      mac.front =
        Object.entries(mac.windows).find(([, window]) => window.bundle === bundle)?.[0] ?? mac.front
    })
  const direct = createLiveDirect({
    platform: 'darwin',
    current: (grant) => controller.signalFor(grant) !== null,
    checkCapture,
    checkOpen: () => ({ kind: 'allowed' }),
    checkKey: () => ({ kind: 'allowed' }),
    surface,
    focus: () => ({ role: 'AXTextArea' }),
    page: () => null,
    trace: async () => JSON.stringify(mac.front && mac.windows[mac.front]),
    sendWindow: async (_grant, input) => {
      const window = mac.front === null ? null : mac.windows[mac.front]
      const what = input.action === 'window_scroll' ? 'scroll' : input.keys

      await act((window?.app ?? '') + ':' + what, () => window?.key?.(mac, what))

      return 'sent'
    },
    apps: {
      resolve: async (name) => {
        const window = Object.values(mac.windows).find(
          ({ app }) => app.toLowerCase() === name.toLowerCase(),
        )

        return window
          ? { name: window.app, bundleId: window.bundle, sensitive: false, ownApp: false }
          : null
      },
      resolveBundle: (bundle) => {
        const window = Object.values(mac.windows).find((one) => one.bundle === bundle)

        return window
          ? { name: window.app, bundleId: bundle, sensitive: false, ownApp: false }
          : null
      },
      running: async () => true,
      open: ({ bundleId }) => open(bundleId),
    },
    openExternal: () => open('com.apple.Safari'),
  })

  const work = createWork(controller)
  const hold = createHold(controller, work, holdMs)
  const hands = createStepHands({
    allowAct: () => true,
    appsAllowed: () => true,
    checkCapture,
    metadata: () => {
      const front = surface()

      return (
        front && {
          ...front,
          surfaceIdentity: front.identity,
          frontmost: true,
          displayId: 'display',
          scale: 2,
          windowFrame: frame,
        }
      )
    },
    snapshot,
    direct: async (step, grant, signal) => {
      const result = await direct(step, grant, signal)

      return result === 'done' ? toolDone : refused(result)
    },
    submit: (intent) => controller.run(intent),
    finishTurn: () => {},
    signalFor: (grant) => controller.signalFor(grant),
  })
  const steps = createStepWork({ work, hold, sessions: controller, ...hands })

  return { owner, controller, surface, snapshot, direct, checkCapture, work, hold, steps }
}
