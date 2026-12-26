// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 335] -- The Skyberga wiring stays in one place. */
import { join } from 'node:path'
import { app, clipboard, screen } from 'electron'
import { abortChat } from '../../../agent/chat-abort.ts'
import { startChat } from '../../../agent/chat.ts'
import { call } from '../../../atlas/client.ts'
import { keychainFor } from '../../../auth/token-store.ts'
import { browsersAllowedHere } from '../../../mexerica/cua-policy.ts'
import { captureHeld } from '../../../mexerica/vault-totp/capture-guard.ts'
import { authSession } from '../../../auth-session.ts'
import { raiseWindow } from '../../../window-raise.ts'
import { isDev } from '../../env.ts'
import { activeLocaleCode } from '../../i18n.ts'
import { cuaDriverConfig } from '../../local-runtime/cua-stream.ts'
import { bundleRoot, getLocalRuntimeState } from '../../local-runtime/index.ts'
import { withSessionConsent } from './settings-wire.ts'
import { computerGate } from '../../local-runtime/mac-screen-app.ts'
import { accountKeyOf } from '../../window-session-core.ts'
import { activeWindowPane } from '../../window-session.ts'
import { describeSensitiveAction } from './action-description.ts'
import { createActionRunner } from './action-runner.ts'
import { cloudAvailability } from './availability.ts'
import { ownChats } from './window-chats.ts'
import { REPLY_IPC, HOST_IPC } from './host-wire.ts'
import { createPanelChat } from './panel-chat.ts'
import { ordinaryPage } from './browser-page.ts'
import { createPointed } from './click-here.ts'
import { createDecisionClient } from './decision-client.ts'
import { desktopDriver } from './driver.ts'
import { spareExecutor } from './execution-adapter.ts'
import { desktopSurfaces } from './surface-look.ts'
import { skybergaEnabled } from './entry.ts'
import { createLiveInput } from '../../skyberga/live/live-input.ts'
import { setLiveOffer } from '../../skyberga/live/live-offer.ts'
import { startSkybergaInputGuard } from './input-guard.ts'
import { createOverlayHost } from './overlay-host.ts'
import { preferences } from './preferences.ts'
import { createSkybergaRuntime } from './runtime.ts'
import { hasExecutionGrant, isExecutionMode } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createChromeHold } from './chrome-hold.ts'
import { createCaptureAdapter, createLiveCapture } from './capture-adapter.ts'
import { createCropDelivery } from './crop-delivery.ts'
import { createSingleCapture } from './point-capture.ts'
import { desktopPointing } from './pointing-host.ts'
import { sameGrant } from './safety-gate.ts'
import { createSessionInk } from './session-ink.ts'
import { createOcrAdapter } from './ocr-adapter.ts'
import { cloudRequest, matches } from './session-link.ts'
import { createHold } from './hold.ts'
import { createPurchase } from './purchase.ts'
import { createWork } from './work.ts'
import { nativeHelper, windowsDriver } from './windows.ts'
import { skybergaProviderKeychain } from './settings-ipc.ts'
import { desktopFeatures } from '../../../../../../packages/skyberga/src/release.ts'
import { ownDecision, scopedDecisionKeychain } from './byok-settings.ts'
import type { SkybergaGrant, DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createSkybergaHudWindow } from './hud-window.ts'
import type { Binding } from './session-link.ts'
import type { BrowserWindow } from 'electron'
export type PanelState = {
  closed: boolean
  source: BrowserWindow | null
  binding: Binding | null
  hud?: ReturnType<typeof createSkybergaHudWindow>
  /** Tells the page that the bar moved: it draws around the camera only at the top. */
  barMoved?: () => void
  /** What the person pointed at went to the conversation, with or without a question. */
  cropTaken?: () => void
  measured: boolean
}
export const appUrl = () =>
  isDev ? new URL(process.env.VITE_DEV_SERVER_URL!).href : 'app://./index.html'

export function createDesktopSession(state: PanelState) {
  globalThis.measure=(name,fn)=>{
    if(!globalThis.timings) return fn()
    const t=performance.now()
    try{return fn()}finally{
      const rec=(globalThis.timings[name]??=[0,0])
      rec[0]++
      rec[1]+=performance.now()-t
    }
  }
  const root = bundleRoot()
  const guardPath = nativeHelper(root, 'guard')
  const driverConfig =
    process.platform === 'win32' || process.platform === 'linux'
      ? windowsDriver(cuaDriverConfig(root, false), guardPath)
      : cuaDriverConfig(root, true)

  if (!driverConfig?.releaseInputOnInterrupt) return
  const dir = app.getPath('userData')
  const access = computerGate(join(dir, 'local-runtime'))
  const prefs = preferences(dir)
  const account = () => {
    const { api, userId } = authSession.context()
    const key = accountKeyOf(api, userId)

    if (!key) throw new Error('Not signed in')

    return key
  }
  const keychain = scopedDecisionKeychain(skybergaProviderKeychain(keychainFor), account)
  const values=()=>globalThis.measure('values',_values)
  const _values = () => {
    const saved = prefs.load(account())

    return { ...saved, allowAct: desktopFeatures.act && saved.allowAct }
  }
  const purchase = createPurchase(
    () => runtime.controller.grant()?.sessionId,
    () => hold,
  )
  let live: SkybergaGrant | null = null
  let exclusions: readonly number[] = []
  const overlay = createOverlayHost({
    executable: join(root, 'skyberga-overlay'),
    deferLaunch: true,
    exclusions: (ids) => {
      exclusions = ids
    },
  })
  const connected=()=>globalThis.measure('connected',_connected)
  const _connected = () => {
    const auth = authSession.context()
    const local = getLocalRuntimeState()

    return (
      !state.closed &&
      Boolean(auth.token) &&
      auth.userId === local.userId &&
      local.connection === 'online'
    )
  }

  const { pane, openChat } = ownChats({ state, connected, live: () => live !== null, appUrl })

  const active=()=>globalThis.measure('active',_active)
  const _active = () => {
    const { binding } = state
    const next = state.source && pane(state.source)

    return binding && next?.teamId === binding.teamId && matches(binding, next) ? binding : null
  }
  const usable = (grant: SkybergaGrant) =>
    !captureHeld() &&
    skybergaEnabled() &&
    matches(grant, active()) &&
    connected() &&
    values().enabled
  const current = (grant) => globalThis.measure('current',()=>curr(grant))
  const curr = (grant: SkybergaGrant) =>
    live !== null &&
    sameGrant(grant, live) &&
    usable(grant) &&
    (grant.mode === 'show' || hasExecutionGrant(live, grant, values().allowAct))
  const decision = (): DecisionConfig => ownDecision(values(), desktopFeatures.jev)

  const available = (b: Binding) =>
    cloudAvailability({ connected, request: () => cloudRequest(b, true), offer: setLiveOffer })

  const toPanel = (channel: string, value: unknown) => {
    const hud = state.hud?.win

    if (hud && !hud.isDestroyed()) hud.webContents.mainFrame.send(channel, value)
  }
  const chat = createPanelChat({
    start: startChat,
    abort: abortChat,
    locale: activeLocaleCode,
    publish: (reply) => toPanel(REPLY_IPC, reply),
    giveBack: (text) => toPanel(HOST_IPC, { type: 'transcript', text }),
  })
  const captureOptions = {
    executable: process.platform === 'win32' ? guardPath : join(root, 'skyberga-capture'),
    protectedApps: () => values().userApps.map(({ bundleId }) => bundleId),
    excludedWindows: () => {
      const hud = state.hud?.captureExclusion()

      return hud ? [...exclusions, hud] : exclusions
    },
  }
  const capture: ReturnType<typeof createCaptureAdapter> = createCaptureAdapter({
    ...captureOptions,
    surface: () => driver.surface(),
  })
  const ocr: ReturnType<typeof createOcrAdapter> = createOcrAdapter({
    ...captureOptions,
    executable: join(root, 'skyberga-ocr'),
    surface: () => driver.surface(),
    timeoutMs: 1000,
  })
  const executor = nativeHelper(root, 'executor')
  const driver = desktopDriver(guardPath, driverConfig, current, () => live, executor)

  function sessionDecision(): DecisionConfig {
    return withSessionConsent(decision(), live && runtime.controller.snapshot(live)?.decision)
  }
  const decide = createDecisionClient({
    settings: sessionDecision,
    consentRevision: () => prefs.consentRevision() + runtime.controller.decisionConsentRevision(),
    current,
    keychain,
    cloud: async () => new Response(null, { status: 404 }),
  })
  const crops = createCropDelivery({
    transport: async () => (await import('../../../atlas/misc')).postFileTransfer,
    // A crop leaves with the session paused, when `live` is empty.
    host: (grant) => (usable(grant) && runtime.controller.signalFor(grant) ? active() : null),
    accept: (place, part) => {
      chat.attach(place, part)
      state.cropTaken?.()
    },
  })
  const surfaces = desktopSurfaces(
    driver,
    access,
    () => isExecutionMode(live?.mode),
    (id) => exclusions.includes(id) || state.hud?.captureExclusion() === id,
  )
  const pointed = createPointed(decide)
  const runner = createActionRunner({
    current,
    admit: (intent) => runtime.checkAction(intent),
    review: (intent, signal) => runtime.reviewAction(intent, signal),
    snapshot: driver.snapshot,
    front: surfaces.sightSurface,
    resolver: pointed.resolver,
    browser: driver.browser,
    prepareBrowserAction: driver.prepareBrowserAction,
    prepare: driver.prepare,
    highlight: overlay.preclick,
    describeSensitiveAction,
  })
  const { sink: liveInput, attach } = createLiveInput()
  const runtime: ReturnType<typeof createSkybergaRuntime> = createSkybergaRuntime({
    enabled: () =>
      !captureHeld() && skybergaEnabled() && !state.closed && (!state.binding || values().enabled),
    connected,
    grantAllowed: current,
    generationChanged: (grant) => {
      live = grant
    },
    deferGuard: true,
    onPointing: (...gesture) => pointing.onPointing(...gesture),
    previewLost: () => pointing.previewLost(),
    launchGuard: (options) => {
      spareExecutor.keep(executor)

      return startSkybergaInputGuard(guardPath, join(root, 'cua-permission'), attach(options))
    },
    releaseInputOnInterrupt: driverConfig.releaseInputOnInterrupt,
    interruptBrowser: driver.browser.interrupt,
    prepareProtectedPaste: (text, target, signal) => driver.preparePaste(text, target, signal),
    prepareQuickInput: (input, target, signal) => driver.prepareQuickInput(input, target, signal),
    ...runner,
    show: overlay.show,
    ...surfaces,
    surface:(...args)=>globalThis.measure('look',()=>{
      const t=performance.now()
      const r=surfaces.surface(...args)
      const delay=265-(performance.now()-t)
      if(globalThis.timings && globalThis.armNumber>=6 && delay>0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delay)
      return r
    }),
    probe:async(...args)=>{
      const t=performance.now()
      const r=await surfaces.probe(...args)
      if(globalThis.timings) console.error('TIMING probe '+Date.now()+' elapsed='+(performance.now()-t).toFixed(1))
      return r
    },
    browserAllowed: (browser, grant, windowId) => driver.browser.allows(browser, grant, windowId),
    browserPage: (surface) =>
      driver.browser.runs(surface.appPid)
        ? driver.browser.pageOf(surface.appPid, surface.windowId)
        : browsersAllowedHere()
          ? ordinaryPage(surface.pages)
          : null,
    userForbiddenApps: () => values().userApps.map((a) => a.bundleId),
    // Raw legacy calls cannot attest their origin or a one-use exec approval.
    hadSurfaceRead: () => true,
    consumeExecApproval: () => false,
    pointPinCapture: {
      locate: driver.locate,
      crop: (_grant, expected, bounds, signal, authorize) =>
        capture(expected, bounds, signal, authorize),
    },
    capturePointing: createSingleCapture({
      currentGrant: () => live,
      locate: driver.locate,
      metadata: driver.metadata,
      cursor: () => screen.getCursorScreenPoint(),
      checkCapture: (grant) => runtime.checkCapture(grant),
      capture,
    }),
    confirmCrop: crops.send,
    pointReplyActions: {
      copy: (text) => void clipboard.writeText(text),
      openConversation: (context) => {
        const { source } = state

        if (!source || active()?.conversationId !== context.conversationId)
          throw new Error('Conversation unavailable')
        raiseWindow(source)
        source.webContents.send('skyberga:v2:conversation', context)
      },
    },
    decisionSettings: decision,
    startMode: () => (values().allowAct ? prefs.mode(account()) : 'show'),
    atLock: purchase.atLock,
    modeChosen: (mode) => prefs.rememberMode(account(), mode),
  })
  const { controller } = runtime
  const changed = () => state.barMoved?.()
  const pointing = desktopPointing({ runtime, driver, live: () => live, dir, root, changed })
  const work = createWork(controller)
  const hold = createHold(controller, work)
  const chrome = createChromeHold(call, controller)

  work.onHalt(chrome)
  const ink = createSessionInk({ overlay, runtime, driver, current, values })

  return {
    ink,
    pointed,
    pointing,
    runtime,
    chat,
    openChat,
    controller,
    work,
    hold,
    purchase,
    chrome,
    driver,
    overlay,
    current,
    sessionDecision,
    connected,
    stop: () => void controller.shutdown(),
    dir,
    root,
    ocr,
    liveCapture: createLiveCapture({ ...captureOptions, look: driver.look }),
    visible: surfaces.visible,
    liveInput,
    screenAllowed: () => access('screen'),
    appsAllowed: () => access('apps'),
    values,
    prefs,
    account,
    keychain,
    teamOf: (win: BrowserWindow) => activeWindowPane(win, account())?.teamId,
    pane,
    active,
    decision,
    available,
  }
}
