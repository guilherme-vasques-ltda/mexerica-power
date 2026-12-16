// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { join } from 'node:path'
import { app, clipboard } from 'electron'
import { keychainFor } from '../../../auth/token-store.ts'
import { authSession } from '../../../auth-session.ts'
import { raiseWindow } from '../../../window-raise.ts'
import { isDev } from '../../env.ts'
import { cuaDriverConfig } from '../../local-runtime/cua-stream.ts'
import { bundleRoot, getLocalRuntimeState } from '../../local-runtime/index.ts'
import { desktopDecisionCredentials } from './desktop-decision-credentials.ts'
import { geminiBase } from './decision-providers.ts'
import { reuseFor } from './settings-wire.ts'
import { computerGate } from '../../local-runtime/mac-screen-app.ts'
import { accountKeyOf } from '../../window-session-core.ts'
import { activeWindowPane } from '../../window-session.ts'
import { describeSensitiveAction } from './action-description.ts'
import { createActionRunner } from './action-runner.ts'
import { createAxResolver } from './ax-resolver.ts'
import { createDecisionClient } from './decision-client.ts'
import { desktopDriver } from './driver.ts'
import { skybergaEnabled } from './entry.ts'
import { createLiveInput } from '../../skyberga/live/live-input.ts'
import { startSkybergaInputGuard } from './input-guard.ts'
import { createOverlayHost } from './overlay-host.ts'
import { preferences } from './preferences.ts'
import { createSkybergaRuntime } from './runtime.ts'
import { hasExecutionGrant, isExecutionMode } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createCaptureAdapter } from './capture-adapter.ts'
import { createCropDelivery } from './crop-delivery.ts'
import { createSingleCapture } from './point-capture.ts'
import { sameGrant } from './safety-gate.ts'
import { cloudRequest, matches } from './session-link.ts'
import { skybergaProviderKeychain } from './settings-ipc.ts'
import type { SkybergaGrant, DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createSkybergaHudWindow } from './hud-window.ts'
import type { Binding } from './session-link.ts'
import type { BrowserWindow } from 'electron'
export type PanelState = {
  closed: boolean
  source: BrowserWindow | null
  binding: Binding | null
  hud?: ReturnType<typeof createSkybergaHudWindow>
  measured: boolean
}
export const appUrl = () =>
  isDev ? new URL(process.env.VITE_DEV_SERVER_URL!).href : 'app://./index.html'

export function createDesktopSession(state: PanelState) {
  const root = bundleRoot()
  const driverConfig = cuaDriverConfig(root, true)

  if (!driverConfig?.releaseInputOnInterrupt) return
  const dir = app.getPath('userData')
  const access = computerGate(join(dir, 'local-runtime'))
  const guardPath = join(root, 'skyberga-guard')
  const overlayPath = join(root, 'skyberga-overlay')
  const keychain = skybergaProviderKeychain(keychainFor)
  const prefs = preferences(dir)
  const account = () => {
    const { api, userId } = authSession.context()
    const key = accountKeyOf(api, userId)

    if (!key) throw new Error('Not signed in')

    return key
  }
  const values = () => prefs.load(account())
  const credentials = desktopDecisionCredentials(dir, keychain)
  let live: SkybergaGrant | null = null
  let cloud = false
  let exclusions: readonly number[] = []
  const overlay = createOverlayHost({
    executable: overlayPath,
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

  function pane(win: BrowserWindow): Binding | null {
    const { userId, token } = authSession.context()

    if (
      state.closed ||
      !token ||
      !userId ||
      win.isDestroyed() ||
      win.webContents.getURL() !== appUrl()
    )
      return null
    const p = activeWindowPane(win, account())

    if (!p?.sessionId || !p.teamId || p.readOnly) return null

    return {
      userId,
      deviceId: getLocalRuntimeState().deviceId,
      teamId: p.teamId,
      conversationId: p.sessionId,
    }
  }
  const active = () => {
    const { binding } = state
    const next = state.source && pane(state.source)

    return binding && next?.teamId === binding.teamId && matches(binding, next) ? binding : null
  }
  const current = (grant: SkybergaGrant) =>
    skybergaEnabled() &&
    live !== null &&
    sameGrant(grant, live) &&
    matches(grant, active()) &&
    connected() &&
    values().enabled &&
    (grant.mode === 'show' || hasExecutionGrant(live, grant, values().allowAct))
  const decision = (): DecisionConfig => {
    const config = values().decision

    return { ...config, availability: config.source !== 'cloud' || cloud ? 'available' : 'offline' }
  }

  async function available(b: Binding) {
    const response = await cloudRequest(b, connected())

    if (!response.ok) return false
    const result = (await response.json()) as { enabled?: boolean; cloud?: boolean }

    cloud = result.cloud === true
    if (matches(b, active())) controller.refreshDecisionSettings()

    return result.enabled === true
  }
  const capture: ReturnType<typeof createCaptureAdapter> = createCaptureAdapter({
    executable: join(root, 'skyberga-capture'),
    surface: () => driver.surface(),
    protectedApps: () => values().userApps.map(({ bundleId }) => bundleId),
    excludedWindows: () => {
      const hud = state.hud?.captureExclusion()

      return hud ? [...exclusions, hud] : exclusions
    },
  })
  const executor = join(root, 'skyberga-executor')
  const driver = desktopDriver(guardPath, driverConfig, current, () => live, executor)

  // The account preference is a ceiling. Session consent can be withdrawn independently.
  function sessionDecision(): DecisionConfig {
    const saved = decision()
    const active = live && runtime.controller.snapshot(live)?.decision

    return { ...saved, consent: saved.consent && active?.source === saved.source && active.consent }
  }
  const decide = createDecisionClient({
    settings: sessionDecision,
    consentRevision: () => prefs.consentRevision() + runtime.controller.decisionConsentRevision(),
    current,
    keychain,
    geminiBase,
    readKey: (source, authorized) =>
      credentials.read(source, reuseFor(sessionDecision(), values()), authorized),
    cloud: (body, signal) => {
      const b = active()

      if (!b) throw new Error('Offline')

      return cloudRequest(b, connected(), body, signal)
    },
  })
  const crops = createCropDelivery({
    transport: async () => (await import('../../../atlas/misc')).postFileTransfer,
    host: (grant) => {
      const b = active()
      const frame = state.source?.webContents.mainFrame

      if (
        !frame ||
        frame.url !== appUrl() ||
        !b ||
        !current(grant) ||
        !runtime.controller.signalFor(grant)
      )
        return null

      return { teamId: b.teamId, frame }
    },
  })
  const runner = createActionRunner({
    current,
    admit: (intent) => runtime.checkAction(intent),
    snapshot: driver.snapshot,
    resolver: createAxResolver(decide),
    browser: driver.browser,
    prepareBrowserAction: driver.prepareBrowserAction,
    prepare: driver.prepare,
    highlight: overlay.preclick,
    describeSensitiveAction,
  })
  const { sink: liveInput, attach } = createLiveInput()
  const runtime: ReturnType<typeof createSkybergaRuntime> = createSkybergaRuntime({
    enabled: () => skybergaEnabled() && !state.closed && (!state.binding || values().enabled),
    connected,
    grantAllowed: current,
    generationChanged: (grant) => {
      live = grant
    },
    deferGuard: true,
    launchGuard: (options) =>
      startSkybergaInputGuard(guardPath, join(root, 'cua-permission'), attach(options)),
    releaseInputOnInterrupt: driverConfig.releaseInputOnInterrupt,
    interruptBrowser: driver.browser.interrupt,
    prepareProtectedPaste: (text, target, signal) => driver.preparePaste(text, target, signal),
    ...runner,
    show: overlay.show,
    surface: (target) => {
      if (!access('screen') || (isExecutionMode(live?.mode) && !access('apps'))) return null
      const sample = driver.surface(target)

      return sample &&
        !exclusions.includes(sample.windowId) &&
        sample.windowId !== state.hud?.captureExclusion()
        ? sample
        : null
    },
    browserAllowed: (browser, grant, windowId) => driver.browser.allows(browser, grant, windowId),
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
      checkCapture: (grant) => runtime.checkCapture(grant),
      capture,
    }),
    confirmCrop: crops.send,
    pointReplyActions: {
      copy: (text) => {
        void clipboard.writeText(text)
      },
      openConversation: (context) => {
        const { source } = state

        if (!source || active()?.conversationId !== context.conversationId)
          throw new Error('Conversation unavailable')
        raiseWindow(source)
        source.webContents.send('skyberga:v2:conversation', context)
      },
    },
    decisionSettings: decision,
  })
  const { controller } = runtime

  return {
    runtime,
    crops,
    controller,
    driver,
    overlay,
    current,
    sessionDecision,
    connected,
    stop: () => void controller.shutdown(),
    dir,
    overlayPath,
    root,
    capture,
    liveInput,
    screenAllowed: () => access('screen'),
    values,
    prefs,
    account,
    keychain,
    credentials,
    pane,
    active,
    decision,
    available,
    cloudReady: () => cloud,
    resetCloud: () => {
      cloud = false
    },
  }
}
