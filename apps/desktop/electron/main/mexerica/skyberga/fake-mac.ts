/* eslint max-lines: ["error", 663] -- One small Mac, whole, for the tests that cross several apps. */
// A small Mac made of data, for the tests that cross several apps: a site with a form, a chat and a
// note. The session, the locks, the resolver and the steps under test are the real ones.
import { createActionRunner } from './action-runner.ts'
import { createPointed } from './click-here.ts'
import { createBehind } from './behind.ts'
import { createLiveDirect } from './live-actions.ts'
import { createHold } from './hold.ts'
import { isBarQuestion } from './host-wire.ts'
import { longReads } from './driver-read.ts'
import { display, fakeRead } from './fake-reading.ts'
import { createPurchase } from './purchase.ts'
import { createAddressed } from './addressed.ts'
import { asksFirst } from './click-question.ts'
import { SkybergaSessionController } from './session-controller.ts'
import type { DownloadAsk } from './download-ask.ts'
import type { readDisplayMessage } from './step-draft.ts'
import { createStepHands } from './step-hands.ts'
import { createStepWork } from './step-work.ts'
import { createWork } from './work.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'

import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { AxSnapshot } from './ax-resolver.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { MessageFrom } from './execution-adapter.ts'
import type { FileFacts, FileTextStep } from './file-texts.ts'
import type { Deps as DirectDeps } from './live-actions.ts'
import type { MacSettingResult } from './mac-settings.ts'
import type { CaptureAdmission, Surface, WindowAddress } from './safety-gate.ts'
import type { SessionDependencies } from './session-controller.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DraftCheck } from './step-draft.ts'

export type FakeControl = AxFacts & {
  automation_id?: string
  /** A sheet or a dialog. */
  notice?: true
  /** What was typed into it. */
  value?: string
  /** Whether an option is chosen, the kind the driver gives its role, and whether it says it is selected. */
  on?: boolean
  subrole?: string
  selected?: boolean
  /** The control that holds it, by position in the window. */
  inside?: number
  frame?: AxSnapshot['windowFrame']
  /** The row it is drawn on, when it is not its own position. */
  row?: number
  press?: (mac: FakeMac) => void
}
export type FakeWindow = {
  pid: number
  id: number
  app: string
  bundle: string
  title: string
  /** A private window of a browser. */
  private?: true
  site?: string
  /** The number the Mac helper gives the tab in front. */
  tab?: string
  /** The address of its page, known once it was opened here. */
  address?: string
  /** Whether the browser went to its tab and is about to load the page again. */
  stale?: boolean
  controls: FakeControl[]
  /** How many times the file open here was written, when there is one. */
  file?: number
  /** Nothing of it can be read, as the window where Finder edits a name. */
  unreadable?: true
  /** Too long even for a whole read. */
  cut?: true
  /** How many of its controls a short read gets to. */
  short?: number
  /** What a key, or `scroll`, does here. */
  key?: (mac: FakeMac, key: string, amount?: number) => void
}
export type FakeMac = Pick<
  Parameters<typeof createStepHands>[0],
  'knownWindow' | 'copied' | 'refusal' | 'told'
> & {
  displayed?: () => object[]
  checkDraft?: (draft: DraftCheck) => boolean
  /** What the field about to be sent holds, when it can be read. */
  message?: (from: MessageFrom) => string | null
  /** As a computer whose helper has no way to read a field back: it answers that none matches. */
  readsNoFields?: boolean
  /** As on the preview of Windows: sending, paying and deleting are left to the person. */
  locked?: boolean
  /** What Safari asks about a download, over its page. */
  downloadAsk?: () => DownloadAsk | null
  /** The person protected the app in front, or it is a bank. */
  guarded?: boolean
  /** Whether the browser is closed when an address is about to open. */
  browserClosed?: boolean
  /** Called when an address was handed to the browser. */
  opened?: () => void
  /** Called when another window of the app was brought to the front. */
  raised?: () => void
  focusRole?: () => string
  /** All it says about the control with the cursor, or null while it says nothing. */
  focusOf?: () => AxFacts | null
  /** Whether an app opened in the background stays behind the one in front. */
  behind?: boolean
  /** Whether the window in front is the field where Finder edits a name. */
  nameField?: () => boolean
  windows: Record<string, FakeWindow>
  /** What is on its disk, as `Desktop/name.txt`. */
  files: Set<string>
  fileText: (step: FileTextStep) => { result: 'done' | 'target_changed'; facts?: FileFacts }
  /** What comes of changing a setting here, when it is not done. */
  setting?: MacSettingResult
  /** The app in front, or null for the empty desk. */
  front: string | null
  /** What really left this Mac: forms and messages sent. */
  sent: string[]
  /** Every action that reached a window. */
  acted: string[]
  /** The controls that had the tab looked at once more with them in hand. */
  heldFor: string[]
  readMs: number
  actMs: number
  /** Times spent reading and acting, in milliseconds. */
  spent: { read: number; act: number }
  /** The next actions that land without anything on the screen showing it. */
  silent: number
  /** The next readings that come back empty, as while a window is still being drawn. */
  blind: number
  /** How many whole reads were asked of it. */
  whole: number
  /** The next times there is no window in front, as while an app is coming up. */
  empty: number
  /** The next actions the executor refuses, once allowed to write and before writing anything. */
  unready: number
  /** The next times the gate cannot tell what the window shows, and refuses the action. */
  unknown: number
  /** The next actions given up before they are allowed to write, as when no mark can be drawn. */
  unmarked: number
  /** How long the next try takes to look for its control. */
  appearing?: () => number
  /** Called when an action is ready and about to be sent. */
  prepared?: (action: string) => void
  /** Called after the control of an action was read, before the action is prepared. */
  marking?: () => void
  /** Called as the window is asked about right before a write. */
  looking?: () => void
  reading?: (whole: boolean) => void
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function fakeMac(): FakeMac {
  const window = (pid: number, app: string, bundle: string, controls: FakeControl[]) => ({
    pid,
    id: pid * 10,
    app,
    bundle,
    title: app,
    ...(app === 'Safari' && { site: 'https://lab.test' }),
    controls,
  })
  const chat = (window: FakeWindow) => ({ ...window, title: 'Bia - ' + window.app })
  const text = (mac: FakeMac, app: string, at: number) =>
    mac.windows[app]?.controls[at]?.value ?? ''

  return {
    files: new Set(['Desktop/notes.txt']),
    fileText: () => ({ result: 'done' }),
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
      Messenger: chat(
        window(20, 'Messenger', 'test.messenger', [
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
      ),
      Notes: window(30, 'Notes', 'com.apple.Notes', [{ role: 'AXTextArea' }]),
    },
    front: null,
    sent: [],
    acted: [],
    heldFor: [],
    readMs: 0,
    actMs: 0,
    spent: { read: 0, act: 0 },
    silent: 0,
    blind: 0,
    whole: 0,
    empty: 0,
    unready: 0,
    unknown: 0,
    unmarked: 0,
  }
}

/** `holdMs`: how long the countdown before a send lasts here. */
export async function fakeSession(
  mac: FakeMac,
  {
    holdMs = 5,
    bar = true,
    over,
    untoldNote,
    ...overrides
  }: Partial<SessionDependencies> & {
    holdMs?: number
    bar?: boolean
    over?: Parameters<typeof createStepWork>[0]['over']
    untoldNote?: Parameters<typeof createStepWork>[0]['untoldNote']
  } = {},
) {
  const owner = { deviceId: 'mac', userId: 'person', conversationId: 'chat' }
  let reads = 0
  /** The field written last, which has the cursor while its window is in front. */
  let cursor: FakeControl | null = null
  /** The page that was in front when an address was about to be opened. */
  let shown: FakeControl[] | undefined
  const readings = new Map<string, FakeWindow>()
  const surface = (): Surface | null => {
    if (mac.empty > 0) {
      mac.empty--

      return null
    }
    const window = mac.front === null ? null : mac.windows[mac.front]

    return window
      ? {
          appPid: window.pid,
          windowId: window.id,
          identity: 'window-' + String(window.id) + ':' + window.title,
          bundleId: window.bundle,
          appName: window.app,
          windowTitle: window.title,
          ...(window.site && { pages: [window.site] }),
          category: 'ordinary',
          focused: true,
        }
      : null
  }
  const checkCapture = (grant?: SkybergaGrant): CaptureAdmission => {
    // The real gate refuses the grant from before a pause.
    if (grant && controller.signalFor(grant) === null) return { kind: 'policy_denied', status: 403 }
    if (mac.guarded) return { kind: 'policy_denied', status: 403 }
    const front = surface()

    // The real gate answers this when macOS reports no window in front.
    return front ? { kind: 'allowed', surface: front } : { kind: 'comm_error' }
  }

  type Probe = Parameters<typeof readDisplayMessage>[2] | undefined

  const snapshot = longReads(
    async ({ target }: { target: WindowAddress }, _, probe: Probe, whole) => {
      const start = performance.now()

      mac.reading?.(whole)
      if (mac.readMs) await pause(mac.readMs)
      mac.spent.read += performance.now() - start
      const aimed =
        mac.behind && Object.values(mac.windows).find(({ id }) => id === target.windowId)
      const window = aimed || (mac.front === null ? null : mac.windows[mac.front])

      if (!window || window.unreadable) return null
      if (mac.blind > 0) {
        mac.blind--

        return null
      }
      const id = 'read-' + String(++reads)

      readings.set(id, window)

      return fakeRead(mac, window, { id, whole, probe })
    },
  )
  const act = async (what: string, effect: () => void) => {
    const start = performance.now()

    if (mac.actMs) await pause(mac.actMs)
    mac.acted.push(what)
    effect()
    mac.spent.act += performance.now() - start
  }
  const pointed = createPointed(async () => ({ ok: false, reason: 'consent_required' }))
  const locked = () => mac.locked === true
  const runner = createActionRunner({
    locked,
    browser: {} as never,
    current: () => true,
    admit: () => ({ kind: 'allowed' }),
    resolver: pointed.resolver,
    front: () => surface(),
    look: async () => {
      mac.looking?.()
      const seen = surface()
      const tab = mac.front === null ? undefined : mac.windows[mac.front]?.tab
      const [startTime, stepTab] = tab?.split('/') ?? []

      return seen && { ...seen, startTime, stepTab }
    },
    snapshot,
    highlight: async () => {
      mac.marking?.()

      return () => true
    },
    describeSensitiveAction: () => 'Type in the window',
    prepare: async (intent, call, _signal, _expires, _control, draft, _drop, held) => {
      // One window can show another conversation: the click lands on what the last reading saw.
      const [reading, at] = String(call.args.element_token).split(':')
      const window = readings.get(reading!)
      const control = window?.controls[Number(at)]

      if (!window || !control) return null
      const typed = intent.action === 'type_text'
      let silent = false

      if (held) mac.heldFor.push(control.label ?? '')

      return {
        child: {} as ChildProcessWithoutNullStreams,
        tab: window.tab,
        write: async () => {
          if (draft && mac.checkDraft?.(draft) === false) return 'not_dispatched'

          return act(window.app + ':' + intent.action + ':' + (control.label ?? ''), () => {
            if (typed) {
              control.value = intent.args.text
              cursor = control
            } else control.press?.(mac)
            silent = mac.silent > 0
            if (silent) mac.silent--
          })
        },
        verify: async (result) =>
          result === 'not_dispatched'
            ? result
            : {
                verification: typed && !silent ? 'verified' : 'unknown',
                evidence: {
                  verified: typed && !silent,
                  via: typed ? 'ax-value' : 'ax-press',
                  observedSummary: typed && !silent ? 'value_changed' : 'no_change',
                },
              },
        discard() {},
      }
    },
  })
  const addressed = createAddressed()
  const purchase = createPurchase(
    () => controller.grant()?.sessionId,
    () => hold,
  )
  const controller: SkybergaSessionController = new SkybergaSessionController({
    enabled: () => true,
    show: async () => () => true,
    blockingReason: () => null,
    captureGate: () => checkCapture(),
    actionGate: (intent) =>
      mac.unknown-- <= 0 && surface()?.windowId === intent.target.windowId
        ? { kind: 'allowed' }
        : { kind: 'policy_denied', status: 403 },
    resolve: (intent, signal) => runner.resolve(intent, signal),
    observe: (intent, signal) => runner.observe(intent, signal),
    confirm: (observed, signal) => runner.confirm(observed, signal),
    dispatch: async (observed, signal, beforeWrite) => {
      const prepared = await runner.prepareDispatch(observed, signal)

      mac.prepared?.(observed.intent.action)
      if (mac.unmarked > 0) {
        mac.unmarked--

        return 'not_dispatched'
      }
      if (mac.unready > 0) {
        mac.unready--
        await beforeWrite(prepared?.canWrite)

        return 'not_dispatched'
      }

      return prepared && (await beforeWrite(prepared.canWrite)) ? prepared.send() : 'not_dispatched'
    },
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop: () => {},
    startMode: () => 'act',
    atLock: purchase.atLock,
    question: asksFirst(() => hold, addressed),
    ...overrides,
  })

  await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
  const open = (bundle: string) =>
    act('open:' + bundle, () => {
      mac.front =
        Object.entries(mac.windows).find(([, window]) => window.bundle === bundle)?.[0] ?? mac.front
    })
  const resolved = (matches: (win: FakeWindow) => boolean) => {
    const win = Object.values(mac.windows).find(matches)

    return win ? { name: win.app, bundleId: win.bundle, sensitive: false, ownApp: false } : null
  }
  const focus = (): AxFacts | null => {
    if (mac.focusOf) return mac.focusOf()
    const here = mac.front === null ? undefined : mac.windows[mac.front]?.controls
    const written = cursor && here?.includes(cursor) ? cursor : null

    return mac.nameField?.()
      ? { role: 'AXTextField', nameField: true }
      : written && !mac.focusRole
        ? { role: written.role, ...(written.label && { label: written.label }) }
        : { role: mac.focusRole?.() ?? 'AXTextArea' }
  }
  const windows: NonNullable<DirectDeps['windows']> = {
    list: async ({ appPid, windowId }, browser) =>
      Object.values(mac.windows)
        .filter((one) => one.pid === appPid && one.id !== windowId && !(browser && one.private))
        .map(({ id, title }) => ({ appPid, windowId: id, title })),
    raise: async ({ windowId }) => {
      mac.front = Object.keys(mac.windows).find((name) => mac.windows[name]?.id === windowId)!
      mac.raised?.()

      return true
    },
  }
  const liveDeps: DirectDeps = {
    locked,
    windows,
    platform: 'darwin',
    current: (grant) => controller.signalFor(grant) !== null,
    checkCapture,
    checkOpen: () => ({ kind: 'allowed' }),
    checkKey: () => ({ kind: 'allowed' }),
    waited: (signal) => controller.sharedInput.waited(signal),
    surface,
    focus,
    page: () => null,
    trace: async () => JSON.stringify(mac.front && mac.windows[mac.front]),
    written: async ({ windowId }) => {
      const file = Object.values(mac.windows).find(({ id }) => id === windowId)?.file

      return file === undefined ? null : 'note:' + String(file)
    },
    sendWindow: async (_grant, input, { moved }) => {
      // As the runtime does with its last look before a key.
      if (moved?.(mac.front === null ? undefined : mac.windows[mac.front]?.tab)) return 'refused'
      if (input.action === 'live_keys' && input.draft && mac.checkDraft?.(input.draft) === false)
        return 'refused'
      const window = mac.front === null ? null : mac.windows[mac.front]
      const typed =
        'menu' in input
          ? input.menu
          : 'text' in input && input.action === 'name_text'
            ? 'name:' + input.text
            : 'keys' in input && input.keys
      const what = typed || 'scroll'

      await act((window?.app ?? '') + ':' + what, () =>
        window?.key?.(mac, what, 'amount' in input ? input.amount : undefined),
      )

      return 'sent'
    },
    apps: {
      resolve: async (name) => resolved(({ app }) => app.toLowerCase() === name.toLowerCase()),
      resolveBundle: async (bundle) => resolved((one) => one.bundle === bundle),
      running: async () => true,
      open: ({ bundleId }) => open(bundleId),
    },
    changeSetting: async ({ setting, value }) => {
      if (!mac.setting) await act(`setting:${setting}:${value}`, () => {})

      return mac.setting ?? 'done'
    },
    moveFile: async ({ from, to }) => {
      if (!mac.files.has(from)) return 'not_found'
      await act(`file:${from}>${to}`, () => mac.files.delete(from) && mac.files.add(to))

      return 'done'
    },
    fileText: async (step) => mac.fileText(step),
    copied: mac.copied,
    openExternal: async (url) => {
      await open('com.apple.Safari')
      const { Safari } = mac.windows
      const { href } = new URL(url)

      if (mac.opened) return mac.opened()
      if (!Safari) return
      // The address in front loads again, and the page that comes has another number.
      if (Safari.address === href) Safari.tab = Safari.tab?.replace(/:(?=\d+$)/u, '0:')
      Safari.address = href
      shown = undefined
    },
  }
  const direct = createLiveDirect(liveDeps)
  const behind = mac.behind && behindOf()

  /** The apps that stay behind, over the same small Mac: only the one in front says where its cursor is. */
  function behindOf() {
    const windowOf = (bundle: string) => {
      const name = Object.keys(mac.windows).find((app) => mac.windows[app]!.bundle === bundle)
      const was = mac.front

      if (!name) return null
      mac.front = name
      const seen = surface()

      mac.front = was

      return seen && { ...seen, focused: was === name }
    }
    const inFront = (pid: number) => mac.front !== null && mac.windows[mac.front]?.pid === pid
    const capture = (grant: SkybergaGrant, given?: Surface | null, covered = false) => {
      if (given === undefined || controller.signalFor(grant) === null) return checkCapture(grant)

      return given && (given.focused || covered)
        ? { kind: 'allowed', surface: given }
        : { kind: 'comm_error' }
    }
    const core = {
      screenAllowed: () => true,
      appsAllowed: () => true,
      controller,
      runtime: { checkCapture: capture, checkKey: () => ({ kind: 'allowed' }) },
      driver: {
        windowOf,
        focus: ({ appPid }: WindowAddress, covered = false) =>
          covered || inFront(appPid) ? focus() : null,
        metadata: (_: WindowAddress, given?: Surface) => {
          const seen = given ?? surface()

          return seen && { ...seen, ...display, surfaceIdentity: seen.identity }
        },
      },
    } as unknown as Parameters<typeof createBehind>[0]

    return {
      focus: core.driver.focus,
      ...createBehind(core, { ...liveDeps, focus: (at) => core.driver.focus(at) }),
    }
  }

  const work = createWork(controller)
  const held = createHold(controller, work)
  // The real bar never gets a question it does not take.
  const hold: typeof held = {
    ...held,
    subscribe: (listener) => held.subscribe((value) => isBarQuestion(value) && listener(value)),
  }

  // The person reads the question for `holdMs` and says yes, unless the test answers first.
  if (bar)
    hold.subscribe((value) => {
      if (!value) return
      hold.shown(value.id, value.check)
      setTimeout(() => hold.accept(value.id), holdMs)
    })
  const hands = createStepHands({
    knownWindow: mac.knownWindow,
    copied: mac.copied,
    refusal: () => mac.refusal?.() ?? null,
    told: (...args) => mac.told?.(...args),
    focus,
    browserClosed: async () => mac.browserClosed === true,
    pageOpened: async ({ url, opened }) => {
      const page = mac.front === null ? undefined : mac.windows[mac.front]

      if (!opened) shown = page?.controls
      if (!page?.address) return null

      return { at: page.address === url, isNew: opened && !page.stale && page.controls !== shown }
    },
    readsBack: !mac.readsNoFields,
    readMessage: async (_target, from) =>
      process.platform === 'win32' && (!from.draft || !from.tab)
        ? null
        : (mac.message?.(from) ?? null),
    readFields: async (_target, drafts) => {
      const texts = drafts.map((draft) => mac.message?.({ byCursor: false, draft }))

      return texts.every((text) => typeof text === 'string') ? texts : null
    },
    checkDraft: async (_, draft) => !mac.readsNoFields && mac.checkDraft?.(draft) !== false,
    allowAct: () => true,
    appsAllowed: () => true,
    checkCapture,
    metadata: () => {
      const front = surface()

      return front && { ...front, ...display, surfaceIdentity: front.identity }
    },
    snapshot,
    direct: async (step, grant, signal, there) => {
      const result = await direct(step, grant, signal, there)

      return result === 'done' ? toolDone : refused(result)
    },
    submit: (intent, _turnId, only) => controller.run(intent, only),
    finishTurn: () => {},
    signalFor: (grant) => controller.signalFor(grant),
    ...behind,
  })
  const steps = createStepWork({
    addressed,
    locked,
    work,
    hold,
    sessions: controller,
    over,
    untoldNote,
    mayPay: purchase.mayPay,
    declined: purchase.declined,
    downloadAsk: async () => mac.downloadAsk?.() ?? null,
    windows,
    mayAnswer: (grant) => checkCapture(grant).kind === 'allowed',
    paid: purchase.settled,
    ...hands,
    async appears(step, grant, signal) {
      if (mac.unready > 0 && mac.appearing) await pause(mac.appearing())

      return hands.appears(step, grant, signal)
    },
  })

  return {
    sees: hands.sees,
    owner,
    controller,
    surface,
    snapshot,
    direct,
    checkCapture,
    work,
    hold,
    steps,
    purchase,
    pointed,
  }
}
