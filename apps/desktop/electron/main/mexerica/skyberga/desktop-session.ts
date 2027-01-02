// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 471] -- The Skyberga wiring stays in one place. */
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
import { createPanelResults } from './panel-result.ts'
import { createAnswerAloud } from './voice/answer-aloud.ts'
import { createSpeech } from './voice/speech.ts'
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
import { createPointHint } from './point-hint.ts'
import { preferences } from './preferences.ts'
import { createSkybergaRuntime } from './runtime.ts'
import { hasExecutionGrant, isExecutionMode } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createChromeHold } from './chrome-hold.ts'
import { createLiveCapture } from './capture-adapter.ts'
import { createCropDelivery } from './crop-delivery.ts'
import { createSingleCapture } from './point-capture.ts'
import { desktopPointing } from './pointing-host.ts'
import { sameGrant } from './safety-gate.ts'
import { createSessionInk } from './session-ink.ts'
import { createSeenConsent } from './seen/consent.ts'
import { sessionPictures } from './session-pictures.ts'
import { cloudRequest, matches } from './session-link.ts'
import { createHold } from './hold.ts'
import { createUndoText } from './undo-text.ts'
import { createMacSettings } from './mac-settings.ts'
import { createQuiet } from './voice/quiet.ts'
import { createPurchase } from './purchase.ts'
import { createAddressed } from './addressed.ts'
import { asksFirst } from './click-question.ts'
import { createWork } from './work.ts'
import { nativeHelper, windowsDriver } from './windows.ts'
import { skybergaProviderKeychain } from './settings-ipc.ts'
import { desktopFeatures } from '../../../../../../packages/skyberga/src/release.ts'
import { ownDecision, scopedDecisionKeychain } from './byok-settings.ts'
import { toElectron } from './windows-places.ts'
import type { SkybergaGrant, DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createSkybergaHudWindow } from './hud-window.ts'
import type { createReadyWindow } from './ready-window.ts'
import type { VoiceState } from '../../../../../../packages/skyberga/src/voice-state.ts'
import type { Binding } from './session-link.ts'
import type { BrowserWindow } from 'electron'
export type PanelState = {
  closed: boolean
  source: BrowserWindow | null
  binding: Binding | null
  hud?: ReturnType<typeof createSkybergaHudWindow>
  /** The pill of the next session, while it waits. */
  ready?: ReturnType<typeof createReadyWindow>
  /** Tells the page what changed in the bar. */
  barMoved?: () => void
  /** What the person pointed at went to the conversation, with or without a question. */
  cropTaken?: () => void
  /** What was asked out loud was answered, and the voice is over. */
  answered?: () => void
  /** The screen is locked, asleep or with another user. */
  away?: () => boolean
  /** The microphone is open for the person, without the button. */
  hears?: () => boolean
  /** The one state every screen shows. */
  voice?: () => VoiceState | undefined
  /** The pill on the screen has its size. */
  settled?: () => void
  measured: boolean
}
export const appUrl = () =>
  isDev ? new URL(process.env.VITE_DEV_SERVER_URL!).href : 'app://./index.html'

export function createDesktopSession(state: PanelState) {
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
  const values = () => {
    const saved = prefs.load(account())

    return { ...saved, allowAct: desktopFeatures.act && saved.allowAct }
  }
  /** Somebody is signed in with Skyberga on. Signed out, nobody has settings to read. */
  const on = () => !state.closed && authSession.context().userId !== null && values().enabled
  const addressed = createAddressed()
  const seenConsent = createSeenConsent(() => prefs.beside(account(), 'seen'))
  let pressChanged = false
  const purchase = createPurchase(
    () => runtime.controller.grant()?.sessionId,
    () => hold,
  )
  let live: SkybergaGrant | null = null
  let exclusions: readonly number[] = []
  const pointHint = createPointHint(join(dir, 'skyberga-point-hint'), activeLocaleCode)
  const overlay = createOverlayHost({
    pointHint: pointHint.text,
    executable: join(root, 'skyberga-overlay'),
    deferLaunch: true,
    exclusions: (ids) => {
      exclusions = ids
    },
  })
  const connected = () => {
    const auth = authSession.context()
    const local = getLocalRuntimeState()

    return (
      !state.closed &&
      Boolean(auth.token) &&
      auth.userId === local.userId &&
      local.connection === 'online'
    )
  }

  const { pane, openChat, takesHelp } = ownChats({
    state,
    connected,
    live: () => live !== null,
    appUrl,
  })

  const active = () => {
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
  const current = (grant: SkybergaGrant) =>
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
  const speech = createSpeech({
    executable: join(root, 'skyberga-voice'),
    theirs: () => answerAloud.theirs(),
    hears: () => state.hears?.() ?? false,
    allowed: () => {
      const { enabled, quick } = values()

      // Nobody is there to hear it, or somebody else is.
      if (state.away?.()) return false

      return enabled && (!quick || (quick.enabled && quick.voiceLocal && quick.spokenReply))
    },
  })
  const answerAloud = createAnswerAloud({
    speech,
    locale: activeLocaleCode,
    answered: () => state.answered?.(),
  })
  let replied: string | null = null
  const { chat, target } = createPanelResults({
    start: startChat,
    abort: abortChat,
    locale: activeLocaleCode,
    publish: (reply) => {
      toPanel(REPLY_IPC, reply)
      const now = reply && `${reply.status} ${reply.text !== ''}`

      // Each word of an answer passes here. Only its beginning and its end change the state.
      if (now !== replied) state.barMoved?.()
      replied = now
    },
    aloud: (id, answer, done) => answerAloud.hear(id, answer, done),
    giveBack: (text) => toPanel(HOST_IPC, { type: 'transcript', text }),
  })
  const pictures: ReturnType<typeof sessionPictures> = sessionPictures({
    ...{ root, guardPath },
    driver: () => driver,
    protectedApps: () => values().userApps.map(({ bundleId }) => bundleId),
    excludedWindows: () => {
      const hud = state.hud?.captureExclusion()

      return hud ? [...exclusions, hud] : exclusions
    },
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
    accept: (place, part, cropOnly) => {
      chat.attach(place, part, cropOnly)
      state.cropTaken?.()
    },
  })
  const surfaces = desktopSurfaces(
    driver,
    access,
    () => isExecutionMode(live?.mode),
    (id) => exclusions.includes(id) || state.hud?.captureExclusion() === id,
  )
  const undo = createUndoText(driver, {
    executable: process.platform === 'darwin' ? executor : undefined,
    look: surfaces.lookInFront,
    grant: () => live,
  })
  const quiet = createQuiet()
  // "Turn it up" is about the volume the person had, not the one set while they talk.
  const settings = createMacSettings({ soundBack: quiet.over })
  const pointCapture = createLiveCapture({ ...pictures.options, look: surfaces.sight })
  const pointed = createPointed(decide)
  const runner = createActionRunner({
    current,
    admit: (intent) => runtime.checkAction(intent),
    review: (intent, signal) => runtime.reviewAction(intent, signal),
    snapshot: driver.snapshot,
    front: surfaces.sightSurface,
    look: surfaces.sight,
    resolver: pointed.resolver,
    browser: driver.browser,
    prepareBrowserAction: driver.prepareBrowserAction,
    prepare: (...args) => {
      const drop = args[6]

      if (drop) state.hud?.dropsAt(toElectron(drop))

      return undo.prepare(...args)
    },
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
      undo.ready()

      return startSkybergaInputGuard(guardPath, join(root, 'cua-permission'), attach(options))
    },
    releaseInputOnInterrupt: driverConfig.releaseInputOnInterrupt,
    interruptBrowser: driver.browser.interrupt,
    prepareProtectedPaste: (text, target, signal) => driver.preparePaste(text, target, signal),
    prepareQuickInput: async (input, target, signal) => {
      runner.acted()
      pressChanged = false
      const job = await undo.prepareQuickInput(input, target, signal)

      if (!job) return job
      const aimed = input.action === 'click_seen'

      // The bar may be right over the place, as it is after its own question.
      if (aimed) state.hud?.follow(toElectron(input.bounds))

      return {
        ...job,
        async send() {
          const result = await job.send()

          pressChanged = typeof result === 'object' && result.evidence.verified === true

          return result
        },
        discard() {
          if (aimed) state.hud?.follow(null)
          job.discard()
        },
      }
    },
    ...runner,
    show: overlay.show,
    ...surfaces,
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
        pictures.capture(expected, bounds, signal, authorize),
    },
    capturePointing: createSingleCapture({
      currentGrant: () => live,
      locate: driver.locate,
      metadata: driver.metadata,
      look: surfaces.sight,
      cursor: () => screen.getCursorScreenPoint(),
      checkCapture: (grant, seen) => runtime.checkCapture(grant, seen),
      capture: pointCapture,
    }),
    confirmCrop: crops.send,
    look: surfaces.sight,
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
    question: asksFirst(() => hold, addressed),
    modeChosen: (mode) => prefs.rememberMode(account(), mode),
  })
  const { controller } = runtime

  controller.subscribe(({ state }) => driver.holdProbe(state === 'confirming_crop'))
  controller.subscribe(({ state }) => state === 'stopped' && undo.clear())
  controller.subscribe(({ state }) => state === 'stopped' && settings.clear())
  const changed = () => state.barMoved?.()
  const pointing = desktopPointing({
    ...{ runtime, driver, live: () => live, dir, root, changed },
    look: surfaces.sight,
    ready: pointCapture.ready,
    learned: pointHint.learned,
  })
  const work = createWork(controller)

  work.onActivity(() => {
    if (work.activity().step !== null) answerAloud.hush()
  })
  const hold = createHold(controller, work)
  const chrome = createChromeHold(call, controller)

  work.onHalt(chrome)
  const ink = createSessionInk({
    ...{ overlay, runtime, driver, current, values },
    blocked: () => Boolean(hold.current()),
    look: surfaces.lookInFront,
  })

  return {
    ink,
    undo,
    quiet,
    settings,
    pointed,
    pointing,
    runtime,
    chat,
    resultTarget: target(() => state.hud?.win.webContents),
    openChat,
    takesHelp,
    controller,
    work,
    hold,
    speech,
    answerAloud,
    purchase,
    seenConsent,
    windowPicture: pointCapture,
    /** Whether the last press changed the window around its place. */
    pressChanged: () => pressChanged,
    addressed,
    chrome,
    driver,
    seen: runner.seen,
    overlay,
    ...{ current, usable },
    sessionDecision,
    connected,
    stop: () => void controller.shutdown(),
    dir,
    root,
    ocr: pictures.ocr,
    liveCapture: createLiveCapture({ ...pictures.options, look: driver.look }),
    visible: surfaces.visible,
    sight: surfaces.sight,
    lookInFront: surfaces.lookInFront,
    liveInput,
    screenAllowed: () => access('screen'),
    appsAllowed: () => access('apps'),
    values,
    on,
    prefs,
    account,
    keychain,
    teamOf: (win: BrowserWindow) => activeWindowPane(win, account())?.teamId,
    pane,
    active,
    decision,
    available,
    annotationHudBounds: () => {
      const win = state.hud?.win

      return win && !win.isDestroyed() && win.isVisible() ? win.getBounds() : null
    },
  }
}
