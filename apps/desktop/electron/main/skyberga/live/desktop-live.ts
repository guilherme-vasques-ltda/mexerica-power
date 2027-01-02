// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 462] -- The Live wiring stays in one place. */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import * as electron from 'electron'
import {
  isExecutionMode,
  isGuardEvent,
  isLiveConfig,
  isSkybergaGrant,
  LIVE_FRAME_GATE,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { authSession } from '../../../auth-session.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../../client-version.ts'
import { activeLocaleCode } from '../../i18n.ts'
import { windowSelector } from '../../mexerica/skyberga/driver-window.ts'
import { downloadOpener } from '../../mexerica/skyberga/open-download.ts'
import { desktopRequest } from '../../mexerica/skyberga/session-link.ts'
import type { createDesktopSession } from '../../mexerica/skyberga/desktop-session.ts'
import type { TrustedFrame } from '../../mexerica/skyberga/ipc.ts'
import { nativeLiveAudio, withMicrophonePermission } from './live-audio.ts'
import { createLiveController } from './live-controller.ts'
import { desktopLiveKeyPrompt } from './desktop-live-key.ts'
import { desktopVoiceVault } from './desktop-voice-vault.ts'
import { installLiveIndicator } from './live-indicator-tray.ts'
import { registerLiveIpc } from './live-ipc.ts'
import { createLiveQuestion } from './live-question.ts'
import { readShown } from '../../mexerica/skyberga/message-text.ts'
import { liveAnnotations } from './live-annotations.ts'
import { createLiveHandoff } from './live-handoff.ts'
import { createLiveMacSettings } from './live-mac-settings.ts'
import { createLivePoint } from './live-point.ts'
import { followSession } from './live-session.ts'
import { createLiveProvider, sameLiveAccount } from './live-provider.ts'
import { actionOutcome, createLiveToolBridge } from './live-tool-bridge.ts'
import { sameScope } from './live-snapshot.ts'
import { liveStepText } from './live-step-copy.ts'
import { LiveFault } from './live-transport.ts'
import { createBehind } from '../../mexerica/skyberga/behind.ts'
import { liveDirectDeps, liveDirectFor } from '../../mexerica/skyberga/live-actions.ts'
import { defaultBrowserClosed } from '../../mexerica/skyberga/browser-closed.ts'
import { createStepHands } from '../../mexerica/skyberga/step-hands.ts'
import { createStepWork } from '../../mexerica/skyberga/step-work.ts'
import { keepTabs } from '../../mexerica/skyberga/step-tab-kept.ts'
import { createUntoldNote } from '../../mexerica/skyberga/notes/told.ts'
import { wireSeen } from '../../mexerica/skyberga/seen/wire.ts'
import { permitsLive } from './live-preferences.ts'
import { besideOwnApp, linkLost, sightPause } from './live-surface.ts'
import { createScreenPermission } from './live-screen-permission.ts'
import { screenHost } from '../../local-runtime/mac-screen.ts'
import { screenPermission } from '../../local-runtime/screen-permission-probe.ts'
import type { OpenCredentialDialog } from '../../mexerica/skyberga/credential-window.ts'

/** The session is paused, over or with the person pointing. */
const HOLDS_LIVE = ['paused_human', 'stopped', 'pointing', 'confirming_crop']

export function registerDesktopLive(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  trusted: (sender: electron.WebContents) => TrustedFrame | undefined,
  settingsFrame: typeof trusted,
  credentialDialog: OpenCredentialDialog,
  sendRequest: (grant: SkybergaGrant, text: string) => boolean,
  enabled = true,
  barShown?: () => boolean,
  showResult?: Parameters<typeof desktopRequest>[0]['showResult'],
  /** For saved requests: a list of steps is over, or something was done outside one. */
  done?: {
    job: NonNullable<Parameters<typeof createStepWork>[0]['over']>
    outside: () => void
    planned: Parameters<typeof desktopRequest>[0]['planned']
    note: Parameters<typeof createUntoldNote>[0]
  },
) {
  const { runtime, driver, controller, liveCapture, screenAllowed, appsAllowed, liveInput } = core
  const device = {
    runtime,
    binding: core.active,
    ...{ current: core.current, usable: core.usable },
    ink: core.ink,
    hold: core.hold,
    openDownload: downloadOpener(electron),
    ...{ outside: done?.outside, planned: done?.planned },
    prepareBrowser: driver.prepareBrowser,
    browserAllowed: driver.refreshBrowser,
  }

  if (!enabled) return { request: desktopRequest({ ...device, cloudConsent: () => false }) }
  let phase: string | null = null
  let claimed = false
  let streamId = randomUUID()
  // Live follows the window in front: each frame and each tool reads it again through the gate.
  // Seeing needs the screen switch only; acting still asks the apps switch at each action.
  const allowed = (grant: SkybergaGrant) => {
    const access = runtime.checkSight(grant)

    return access.kind === 'allowed' ? access.surface : null
  }
  const hostBinary = screenHost(core.root)
  const screen = createScreenPermission({
    probe: () =>
      process.platform === 'darwin' ? screenPermission(hostBinary, false) : Promise.resolve(true),
    granted: () => live.resume('screen_permission'),
  })
  const provider = createLiveProvider({
    key: (account) => core.keychain.get(account),
    cloud: async (config, signal) => {
      const auth = authSession.context()
      const binding = core.active()
      const grant = controller.grant()

      if (
        !binding ||
        !grant ||
        !auth.token ||
        auth.userId !== grant.userId ||
        !live.mintFor(grant, config)
      )
        throw new LiveFault('live_consent_revoked')

      return fetch(
        auth.api + '/teams/' + encodeURIComponent(binding.teamId) + '/skyberga/live/session',
        {
          method: 'POST',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.any([signal, auth.signal]),
          headers: {
            authorization: 'Bearer ' + auth.token,
            'content-type': 'application/json',
            [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
          },
          body: JSON.stringify({ grant, config, streamId }),
        },
      )
    },
  })
  const question = createLiveQuestion(
    core.hold,
    driver.surface,
    driver.focus,
    undefined,
    undefined,
    (window, byKey, grant, signal) =>
      readShown(
        { checkCapture: (now) => runtime.checkCapture(now), ...driver.reading },
        grant,
        window,
        { byCursor: byKey },
        signal,
      ),
    core.addressed,
    { look: (grant, signal) => hands.look(grant, signal), mayPay: core.purchase.mayPay },
  )
  const asked = question.guard(liveDirectFor(core))
  const direct: typeof asked = async (...args) => {
    const outcome = await asked(...args)

    if (!outcome.ok) driver.reading.unsent()

    return outcome
  }
  const seen = wireSeen(core)
  const liveDeps = liveDirectDeps(core)
  const behind = createBehind(core, liveDeps)
  const hands = createStepHands({
    allowAct: () => core.values().allowAct,
    appsAllowed,
    ...driver.reading,
    written: driver.written,
    knownWindow: driver.surface,
    focus: driver.focus,
    copied: driver.copied,
    snapshot: driver.snapshot,
    seen: core.seen,
    ...behind,
    direct: seen.guard((...step) => behind.direct(...step)),
    turn(turnId) {
      behind.turn(turnId)
      seen.turn(turnId)
    },
    submit(intent, turnId, only) {
      seen.drop()

      return runtime.submit(intent, turnId, only)
    },
    finishTurn: (grant, turnId) => runtime.finishTurn(grant, turnId),
    signalFor: controller.signalFor.bind(controller),
    browserClosed: defaultBrowserClosed,
  })
  const steps = createStepWork({
    addressed: core.addressed,
    work: core.work,
    hold: core.hold,
    mayPay: core.purchase.mayPay,
    declined: core.purchase.declined,
    downloadAsk: driver.downloadAsk,
    windows: driver.windows,
    mayAnswer: (grant, site) => runtime.checkPrompt(grant, site).kind === 'allowed',
    over: done?.job,
    unsent: () => driver.reading.unsent(),
    paid: core.purchase.settled,
    untoldNote: done && createUntoldNote(done.note),
    activity: (line, hold) =>
      core.work.step(line ? liveStepText(line, activeLocaleCode()) : null, { hold }),
    sessions: controller,
    ...hands,
  })

  steps.subscribe(() => core.work.job(steps.onBar(controller.grant()?.sessionId)))
  const handoff = createLiveHandoff({
    send: sendRequest,
    steps,
    tell: (text) => live.tell(text),
    session: () => controller.grant()?.sessionId ?? null,
  })
  const pointer = createLivePoint({ ink: core.ink, sessions: controller })
  const untoldNote = done && createUntoldNote(done.note)
  const tool = createLiveToolBridge({
    direct,
    askBot: handoff.ask,
    botWorking: handoff.working,
    untoldNote: (grant, stream) => untoldNote?.(stream, allowed(grant)?.bundleId) ?? null,
    acted() {
      handoff.forget()
      done?.outside()
    },
    context(grant) {
      const current = controller.grant()
      const access = allowed(grant)
      const metadata = access && driver.metadata(access)

      if (!current) return null

      return {
        grant: current,
        allowAct: core.values().allowAct,
        appsOff: isExecutionMode(current.mode) && !appsAllowed(),
        target: metadata && windowSelector(metadata, 'live-selector'),
      }
    },
    async submit(intent, turnId) {
      if (intent.action === 'type_text') {
        const { role, redactedLabel } = intent.target.semantic

        const field = question.typed(role, redactedLabel, intent.args.text)

        if (field) core.addressed.typed(field, intent.target)
      }
      if (intent.action === 'show') pointer.forget()
      try {
        return actionOutcome(await runtime.submit(intent, turnId))
      } finally {
        runtime.finishTurn(intent.grant, turnId)
      }
    },
    step: (grant, line) => live.caption.step(grant, liveStepText(line, activeLocaleCode())),
    ...liveAnnotations(core, handoff, pointer),
  })
  const consent = (config: unknown) => permitsLive(config, core.values())
  const voice = desktopVoiceVault(core, () => live)
  const live: ReturnType<typeof createLiveController> = createLiveController({
    grant: controller.grant.bind(controller),
    consent,
    blocked(grant, config) {
      const session = controller.snapshot(grant)

      if (!session || HOLDS_LIVE.includes(session.state)) return 'user_interrupted'
      if (!screenAllowed() || !consent(config)) return 'consent_revoked'
      if (linkLost(core)) return 'provider_disconnected'
      const health = runtime.guard?.health()

      if (health?.secureInput) return 'secure_input'
      if (!health?.tapActive) return 'window_lost'

      return sightPause({
        access: runtime.checkSight(grant, besideOwnApp(core.visible(driver.glance()))),
        focused: () => !!driver.glance()?.focused,
        blocked: runtime.sightBlocked(grant),
        screenMissing: config.videoEnabled && screen.missing(),
      })
    },
    ready: async () => (await runtime.guard?.live(true)) ?? false,
    connect: provider,
    connectVoiceConnection: voice.connect,
    openAudio: withMicrophonePermission(
      electron.systemPreferences,
      nativeLiveAudio(join(core.root, 'skyberga-live-audio')),
    ),
    async capture(grant, signal) {
      const sees = (sample: typeof seen) =>
        runtime.checkSight(grant, core.visible(sample)).kind === 'allowed'
      const seen = await driver.look()

      // Between windows, or with no window Live may see in front, the picture just waits.
      if (!seen || !sees(seen)) {
        // macOS hides every window from an app without Screen Recording: that counts as a failure.
        if (!seen && !signal.aborted) screen.frameFailed()

        return null
      }
      const data = await liveCapture(seen, signal, sees)

      if (!data) {
        if (!signal.aborted) screen.frameFailed()

        return null
      }
      screen.frameSent()
      try {
        const image = electron.nativeImage.createFromBuffer(
          Buffer.from(data.buffer, data.byteOffset, data.byteLength),
        )
        const size = image.getSize()
        const ratio = Math.min(1, 960 / Math.max(size.width, size.height))

        if (image.isEmpty()) throw new LiveFault('live_screen_unavailable')

        return {
          grid: image.resize(LIVE_FRAME_GATE).toBitmap(),
          picture: (ratio < 1
            ? image.resize({
                width: Math.max(1, Math.round(size.width * ratio)),
                height: Math.max(1, Math.round(size.height * ratio)),
              })
            : image
          ).toJPEG(68),
        }
      } finally {
        data.fill(0)
      }
    },
    tool,
    heard: (speaker, text) => {
      handoff.hear(speaker, text)
      question.hear(speaker, text)
    },
    asking: question.asking,
    capCents: () => core.values().liveCapCents,
    cancelTools(grant) {
      if (controller.signalFor(grant)) controller.revokeOnDisconnect()
    },
  })
  const offIndicator = installLiveIndicator(live, undefined, barShown)
  const offPhase = live.subscribe((snapshot) => {
    if (!snapshot.broadcast.active) handoff.forget()
    if (snapshot.broadcast.state === 'live_connecting' && phase !== 'live_connecting') {
      streamId = randomUUID()
      claimed = false
    }
    if (phase && phase !== 'live_off' && snapshot.broadcast.state === 'live_off')
      void runtime.guard?.live(false)
    phase = snapshot.broadcast.state
    screen.wait(snapshot.broadcast.pausedReason === 'screen_permission')
    if (snapshot.broadcast.active) handoff.flush()
  })
  const offSession = controller.subscribe(followSession(live, core.work))

  const on = () => (live.snapshot()?.broadcast.state ?? 'live_off') !== 'live_off'

  liveInput.on = on
  liveInput.event = (event, reason) => {
    if (!isGuardEvent(event) || !sameScope(event, live.snapshot())) return
    // The person's own key or click in the window being written in cuts that step, never Live.
    if (event.type === 'takeover' && reason && reason !== 'pointing' && controller.personStarted())
      return
    if (event.type === 'escape' || event.type === 'takeover') void live.interrupt()
    else if (event.type === 'secureInput') live.suspend('secure_input')
    else live.suspend('window_lost')
  }
  const keyPrompt = desktopLiveKeyPrompt(
    core,
    (provider) => {
      const config = live.snapshot()?.config

      if (config?.credentialSource === 'byok' && sameLiveAccount(config.provider, provider))
        live.suspend('consent_revoked')
    },
    credentialDialog,
  )
  const offIpc = registerLiveIpc(
    electron.ipcMain,
    live,
    trusted,
    core.active,
    () => electron.BrowserWindow.getAllWindows().map((win) => win.webContents),
    (provider, trusted, sender) => {
      const { signal } = authSession.context()
      const account = core.account()

      return keyPrompt(
        provider,
        () => !signal.aborted && trusted() && core.account() === account,
        sender,
      )
    },
    (sender) => (core.values().enabled ? settingsFrame(sender) : undefined),
    createLiveMacSettings(() => live.snapshot()?.broadcast.pausedReason ?? null, hostBinary),
    voice.prepare,
  )

  return {
    steps,
    /** For the one press after a password, in a window that is behind. */
    password: {
      ...behind,
      sees: hands.sees,
      open: (app: Parameters<typeof liveDeps.apps.open>[0]) => liveDeps.apps.open(app),
    },
    revoke() {
      voice.invalidate()
      live.suspend('consent_revoked')
    },
    recheck: live.recheck,
    /** Each line the person or Live says, and each step Live takes. */
    onUse: live.caption.subscribe,
    voiceConnection: voice.availability,
    /** Whether Live has the microphone, and each time that may have changed. */
    on,
    onPhase: (listener: Parameters<typeof live.subscribe>[0]) => live.subscribe(listener),
    request: desktopRequest({
      ...device,
      seen,
      steps: keepTabs(steps, controller, driver.holdProbe),
      pointer: process.platform !== 'linux',
      showResult,
      returned: (ms) => core.work.returned(ms),
      cloudConsent: () =>
        core.sessionDecision().source === 'cloud' && core.sessionDecision().consent,
      voiceVault: voice.authorize,
      liveMint(grant, config, claim, id) {
        if (
          id !== streamId ||
          !isSkybergaGrant(grant) ||
          !isLiveConfig(config) ||
          config.credentialSource !== 'cloud' ||
          !live.mintFor(grant, config)
        )
          return false
        if (!claim) return claimed
        if (claimed) return false
        claimed = true

        return true
      },
    }),
    dispose() {
      liveInput.event = undefined
      liveInput.on = undefined
      offIndicator()
      screen.wait(false)
      offPhase()
      offSession()
      handoff.dispose()
      question.dispose()
      pointer.dispose()
      seen.dispose()
      offIpc()
      voice.dispose()
    },
  }
}
