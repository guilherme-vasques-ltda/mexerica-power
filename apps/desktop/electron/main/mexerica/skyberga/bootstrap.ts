// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 607] -- Skyberga's features share the panel lifecycle. */
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, dialog, globalShortcut, ipcMain, powerMonitor, session } from 'electron'
import { panelText } from './panel-text.ts'
import { authSession } from '../../../auth-session.ts'
import { activeLocaleCode } from '../../i18n.ts'
import { serveAppAssets } from '../../app-protocol.ts'
import { onComputerAccessRevoked } from '../../local-runtime/computer-access.ts'
import { getLocalRuntimeState } from '../../local-runtime/index.ts'
import { allowsSessionMode, isExecutionMode } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { createBarHost } from './bar-host.ts'
import { startCornerBrowser } from './corner-browser/desktop.ts'
import { registerAvailability } from './availability.ts'
import { resultDelivery } from './result-delivery.ts'
import { personalConnectionTests } from './decision-providers.ts'
import { appUrl, createDesktopSession } from './desktop-session.ts'
import { attachSkyberga, skybergaEnabled } from './entry.ts'
import { panelSender, registerPanelHost } from './host-ipc.ts'
import { createQuickHostHooks } from './quick-host.ts'
import { createNumbersHost } from './numbers/host.ts'
import { HUD_URL, createSkybergaHudWindow } from './hud-window.ts'
import { createReadyWindow } from './ready-window.ts'
import { acceleratorOf, createMenuHost } from './menu-host.ts'
import { markAuxiliaryWindow } from '../auxiliary-windows.ts'
import { createIdleStop } from './idle-stop.ts'
import { slidesIn } from './slides-in.ts'
import { staysBehind } from './stays-behind.ts'
import { createPanelVoice } from './panel-voice.ts'
import { createAppleSpeechAsrEngine } from './voice/asr.ts'
import { microphone } from './voice/microphone.ts'
import { voiceNow } from './voice/now.ts'
import { withoutOwnVoice } from './voice/own-voice.ts'
import { HOST_IPC } from './host-wire.ts'
import { registerSkybergaIpc } from './ipc.ts'
import { watchScreenAway } from './screen-away.ts'
import { liveKeyStatus } from '../../skyberga/live/live-key-prompt.ts'
import { SETTINGS_IPC, effectiveQuickSettings } from './settings-wire.ts'
import { registerDesktopLive } from '../../skyberga/live/desktop-live.ts'
import { workInCourse } from '../../../../../../packages/skyberga/src/bar.ts'
import { desktopFeatures } from '../../../../../../packages/skyberga/src/release.ts'
import { keyDialog, scopedKeyDialog } from './byok-dialog.ts'
import { ownDecisionPatch } from './byok-settings.ts'
import { credentialDialogs } from './credential-window.ts'
import { startNotes } from './notes/desktop.ts'
import { startSaved } from './saved/desktop.ts'
import { matches } from './session-link.ts'
import { registerSkybergaSettingsIpc, pickMacProtectedApp } from './settings-ipc.ts'
import { planningSettings } from './session-owner.ts'
import { desktopEngineStatus } from './engine-status.ts'
import { toElectron } from './windows-places.ts'
import { wireWatch } from './watch/wire.ts'
import type { PanelState } from './desktop-session.ts'
import type { AppWindows } from './menu-host.ts'
import type { JevKeyStatus } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaSettingsPatch } from './settings-wire.ts'
import type { TrustedFrame } from './ipc.ts'
import type { WebContents } from 'electron'
const partition = 'skyberga-hud'

export function startSkyberga({
  stopLive,
  windows,
}: { stopLive?: () => void; windows?: AppWindows } = {}) {
  if (!skybergaEnabled()) return
  const state: PanelState = { closed: false, source: null, binding: null, measured: false }
  const core = createDesktopSession(state)

  if (!core) return
  const { runtime, controller, driver, overlay, pointing } = core
  const { connected, stop, values, on, pane, active, decision } = core
  let activation = 0
  let accelerator: string | undefined
  const idle = createIdleStop(stop)
  const bar = createBarHost(core, state)

  function trusted(sender: WebContents): TrustedFrame | undefined {
    const win = BrowserWindow.fromWebContents(sender)

    if (!win || state.closed) return
    const panel = state.hud?.win === win
    const owner = () => (panel ? active() : pane(win))

    return {
      url: panel ? HUD_URL : appUrl(),
      owner: () => {
        const context = owner()

        if (!context) return null
        const { userId, deviceId, conversationId } = context

        return { userId, deviceId, conversationId }
      },
      approvalFocused: (id) => panel && Boolean(state.hud?.approvalFocused(id)),
      personPressed: async (id) => panel && runtime.guard.press.take(id),
      permit: async (command, previous) => {
        const next = owner()

        if (!next || !matches(previous, next)) return false
        if (command.type === 'stop' || command.type === 'pause') return true
        if (!values().enabled || !connected()) return false
        if (command.type === 'setMode' && !allowsSessionMode(command.mode, values().allowAct))
          return false
        if (
          command.type === 'configureDecision' &&
          (command.source !== decision().source || (command.consent && !decision().consent))
        )
          return false
        if (command.type === 'start') {
          const epoch = activation

          if (panel || command.conversationId !== next.conversationId) return false
          if (controller.grant()) return true
          if (
            !(await availability.admits(sender, next)) ||
            epoch !== activation ||
            state.closed ||
            !matches(next, owner()) ||
            owner()?.teamId !== next.teamId ||
            !values().enabled
          )
            return false
          if (controller.grant()) return true
          runtime.ensureGuard()
          overlay.restart()
          state.source = win
          state.binding = next
        } else if (!matches(next, active())) return false

        return true
      },
    }
  }
  const ready = createReadyWindow(
    () => {
      const panel = createSkybergaHudWindow(BrowserWindow, {
        bar: bar.options,
        document: HUD_URL,
        partition,
        preload: join(dirname(fileURLToPath(import.meta.url)), 'preload.cjs'),
        onInputScope: (scope) => {
          if (state.hud === panel) runtime.guard?.setHud(scope)
        },
        tookKeyboard: () =>
          process.platform === 'darwin' && workInCourse(core.work.activity())
            ? (runtime.guard?.tookKeyboard() ?? null)
            : null,
        onUnavailable: (win) => {
          const ending = core.hold.current()

          if (state.hud?.win === win && ending) core.hold.unavailable(ending.id)
        },
      })

      staysBehind(panel.win)
      markAuxiliaryWindow(panel.win)

      return panel
    },
    () => on() && !controller.grant(),
  )

  state.ready = ready
  // Beside the clock of the Mac, where the shortcut may also be taken for good.
  const menu =
    process.platform === 'darwin' && windows
      ? createMenuHost(core, state, {
          windows,
          change: (patch) => change(patch),
          focus: () => {
            runtime.guard?.personCame()
            focusPanel(true)
          },
        })
      : undefined

  state.settled = menu?.opened
  const availability = registerAvailability(
    core,
    appUrl,
    {
      show: () => ready.show(),
      giveUp() {
        ready.giveUp()
        menu?.refused()
      },
    },
    menu?.asked,
  )
  const offIpc = registerSkybergaIpc(ipcMain, controller, trusted)
  const settingsFrame = (sender: WebContents) => {
    const frame = trusted(sender)

    if (!frame || sender === state.hud?.win.webContents) return frame

    return {
      ...frame,
      owner: () => {
        const { userId, token } = authSession.context()

        if (!userId || !token) return null

        return (
          frame.owner() ?? { userId, deviceId: getLocalRuntimeState().deviceId, conversationId: '' }
        )
      },
    }
  }

  const sendRequest = panelSender(core)
  const results = resultDelivery(core, trusted, () => state.source?.webContents)
  const openCredentialDialog = credentialDialogs(() => controller.shutdown())
  const live = registerDesktopLive(
    core,
    trusted,
    settingsFrame,
    openCredentialDialog,
    sendRequest,
    desktopFeatures.live,
    () => state.hud?.shown() ?? false,
    results.show,
    {
      job: (job) => requests?.over(job),
      planned: (...turn) => requests?.plannedFor(...turn),
      outside: () => requests?.recorder.spoil('other'),
      note: (bundleId) => notes?.noteFor(bundleId) ?? null,
    },
  )
  const notes = startNotes(core, settingsFrame)
  const requests = live.steps && startSaved(core, state, settingsFrame, live.steps, live.password)
  const panelProtocol = session.fromPartition(partition).protocol
  const manageKey = keyDialog(core.keychain, openCredentialDialog)

  serveAppAssets(panelProtocol)
  /** What the person chose, in Settings or in the menu bar. */
  const change = async (
    { windowWatch, cornerBrowser, menuBar, seesWindow, ...patch }: SkybergaSettingsPatch,
    status?: JevKeyStatus,
  ) => {
    if (seesWindow !== undefined) core.seenConsent.turn(seesWindow)
    if (windowWatch !== undefined) watch?.setting(windowWatch)
    if (cornerBrowser !== undefined) corner.setSetting(cornerBrowser)
    if (patch.enabled === false || patch.quick || patch.userApps) void core.ink.clear('session')

    const saved = core.prefs.update(core.account(), ownDecisionPatch(patch, decision), status)

    if (!saved.enabled || patch.liveConsent === false || patch.liveConfig) live.revoke?.()
    else if (patch.userApps || patch.quick) live.recheck?.()
    if (!saved.enabled) {
      activation++
      stop()
      stopLive?.()
    } else if (!saved.allowAct && isExecutionMode(controller.grant()?.mode)) stop()
    else if ('source' in patch || 'consent' in patch || 'openrouterModel' in patch)
      controller.refreshDecisionSettings()
    if (menuBar !== undefined) core.prefs.menuBar(core.account(), menuBar)
    if (patch.shortcuts || patch.enabled !== undefined) bindShortcut()
    voice.changed()
    ready.rest()
    menu?.refresh()
    if (core.speech.off()) core.speech.stop()
    requests?.changed()
    if (patch.liveConfig || patch.liveConsent !== undefined || patch.liveCapCents !== undefined)
      state.hud?.win.webContents.mainFrame.send(SETTINGS_IPC.liveChange)
  }

  const settings = registerSkybergaSettingsIpc(ipcMain, {
    protocol: panelProtocol,
    look: core.sight,
    trusted: settingsFrame,
    authSignal: () => authSession.context().signal,
    liveKeys: () => liveKeyStatus(core.account),
    voiceConnection: live.voiceConnection,
    planningAi: planningSettings(core.active, () => core.prefs.planningPreference(core.account())),
    controller,
    keychain: core.keychain,
    load: async () => {
      const settings = {
        ...values(),
        ...watch?.settings(),
        ...corner.settings(),
        ...(menu && { menuBar: core.prefs.menuBar(core.account()) }),
        ...(process.platform === 'darwin' && { seesWindow: core.seenConsent.on() }),
      }

      return { ...settings, decision: decision() }
    },
    update: (_, patch, status) => change(patch, status),
    openCredential: openCredentialDialog,
    manageDecisionKey: scopedKeyDialog(manageKey, core.account, desktopFeatures.jev),
    pickApp: () => pickMacProtectedApp(dialog),
    ...personalConnectionTests,
    cloudTest: async () => ({ ok: false, reason: 'offline' }),
    engine: desktopEngineStatus,
  })

  const quickHost = createQuickHostHooks(core)
  const corner = startCornerBrowser({
    partition,
    setting: (enabled) => core.prefs.cornerBrowser(core.account(), enabled),
    source: () => state.hud?.win,
    allowed: () =>
      !state.closed &&
      values().enabled &&
      values().allowAct &&
      isExecutionMode(controller.grant()?.mode) &&
      Boolean(active()) &&
      !screenAway.away(),
  })

  // Drawn by the Mac overlay alone: elsewhere a number would be chosen that nobody saw.
  const numbers =
    process.platform === 'darwin'
      ? createNumbersHost(core, globalShortcut, () => state.barMoved?.())
      : undefined

  const onText = panelText(core, { corner, requests, numbers, quick: quickHost })

  state.cropTaken = () => quickHost.forget()
  const screenAway = watchScreenAway(powerMonitor, () => {
    voice.refresh()
    if (screenAway.away()) {
      core.speech.stop()
      watch?.pause()
    } else {
      const context = active()

      if (context && controller.snapshot(context)?.state === 'idle') watch?.resume()
    }
  })

  state.away = screenAway.away
  const watch = wireWatch(core, screenAway.away, idle, () => state.barMoved?.())
  const sleepWatch = () => watch?.sleep()

  powerMonitor.on('suspend', sleepWatch)
  const asr = withoutOwnVoice(
    createAppleSpeechAsrEngine({ executable: join(core.root, 'skyberga-asr') }),
    core.speech,
    () => {
      if (core.answerAloud.over()) state.answered?.()
      state.barMoved?.()
    },
  )
  const offSpeech = core.speech.onEvent(({ event }) => {
    // Its last word is still in the room: the next state comes with the microphone, in `answered`.
    if (event !== 'end' || core.speech.saying() !== null) state.barMoved?.()
  })
  const offLevel = asr.onEvent((event) => {
    const panel = state.hud?.win

    if (event.type === 'level' && panel && !panel.isDestroyed())
      panel.webContents.mainFrame.send(HOST_IPC, { type: 'level', level: event.rms })
  })
  const voice = createPanelVoice({
    asr,
    settings: () => ({
      quick: effectiveQuickSettings(values()),
      listenWhilePointing: values().listenWhilePointing,
    }),
    session: () => {
      const context = active()
      const snapshot = state.hud && context && controller.snapshot(context)

      return snapshot && snapshot.state !== 'stopped' && !screenAway.away()
        ? { id: snapshot.sessionId, pointing: snapshot.state === 'pointing' }
        : null
    },
    liveOn: () => live.on?.() ?? false,
    microphone,
    control: (action) => {
      if (corner.control(action)) return Promise.resolve(true)
      if (action === 'cancel') requests?.cut()

      return quickHost.control(action)
    },
    instant: onText,
    send(text) {
      const grant = controller.grant()
      // "When I say" has a word that keeps it from the instant commands.
      const heard = Promise.resolve(watch?.text(text))
        .then(async (handled) => handled || Boolean(await requests?.hears(text)))
        .catch(() => null)

      void Promise.resolve(heard).then(async (done) => {
        if (done || (await corner.request(text))) return
        quickHost.forget()
        if (grant) sendRequest(grant, text, true)
      })
    },
    show(update) {
      const panel = state.hud?.win

      if (panel && !panel.isDestroyed()) panel.webContents.mainFrame.send(HOST_IPC, update)
    },
    used: idle.used,
    quiet: core.quiet.set,
    work: core.work,
    hold: core.hold,
    onHearsStop: () => state.barMoved?.(),
    onTurn: () => {
      core.answerAloud.turn('talking', voice.theirs())
      core.speech.turned()
      state.barMoved?.()
    },
    onCalled: () => core.speech.warm(activeLocaleCode()),
    locale: activeLocaleCode,
  })

  state.answered = () => voice.answered()
  state.hears = () => voice.turn().mic
  const removeHost = registerPanelHost(state, core, trusted, {
    away: screenAway.away,
    onQuickText: onText,
    saved: () => requests?.bar() ?? null,
    ...(watch && { watch }),
    onCarryOn: () => requests?.carryOn(),
    onVoice: (type) => {
      // The button is the person's turn to talk.
      core.answerAloud.turn('button', type === 'startVoice')
      if (type === 'startVoice') core.speech.warm(activeLocaleCode())

      return voice.request(type)
    },
    // A request waiting for an answer is already in view, and only the shortcut goes to it.
    onShow: () => focusPanel(false),
    onLive: live.onPhase,
    hearsStop: () => voice.hearsStop(),
    voice: (now) =>
      voiceNow(core, now, {
        ...voice.turn(),
        callable: effectiveQuickSettings(values()).voiceContinuous,
      }),
    pointing: pointing.button,
    numbers,
  })
  const offLive = live.onPhase?.(voice.refresh)

  function focusPanel(approval: boolean) {
    const b = active()
    const ticket = b ? controller.snapshot(b)?.approval?.ticketId : undefined
    const focus = ticket ? 'approval' : 'composer'

    if (!b || !state.hud || !state.measured || (ticket && !approval)) return
    state.hud.setFocus(focus, ticket)
    settings.requestFocus(state.hud.win.webContents, focus)
  }
  function bindShortcut() {
    if (accelerator) globalShortcut.unregister(accelerator)
    accelerator = undefined
    // With the menu bar the shortcut also opens it, so it is heard with no session too.
    if ((!state.binding && !menu) || !on()) return
    const keys = { ctrl: 'control', shift: 'shift', alt: 'option', mod: 'command' } as const
    const chord = values().shortcuts.pointAndAsk.split('+')

    if (
      state.binding &&
      chord.every((key): key is keyof typeof keys => Object.hasOwn(keys, key)) &&
      !(chord.includes('ctrl') && chord.includes('alt'))
    )
      runtime.guard.setChord(chord.map((key) => keys[key]))
    const shortcut = acceleratorOf(values().shortcuts.focusHud)

    try {
      if (globalShortcut.register(shortcut, menu?.open ?? (() => focusPanel(true))))
        accelerator = shortcut
    } catch {
      /* An unavailable accelerator never grants focus. */
    }
  }
  function release() {
    corner.close()
    watch?.clear()
    idle.clear()
    pointing.close()
    state.source?.off('closed', stop)
    state.source = null
    state.binding = null
    bindShortcut()
    const old = state.hud

    state.hud = undefined
    state.measured = false
    if (old && !old.win.isDestroyed()) old.win.destroy()
    overlay.dispose()
    ready.rest()
  }
  const offUse = live.onUse?.(idle.used)
  const offVisual = controller.subscribe((snapshot, expiresAt, points) =>
    overlay.render(snapshot, expiresAt, points),
  )
  const offHud = controller.subscribe((snapshot) => {
    menu?.refresh()
    if (snapshot.state === 'stopped') {
      voice.refresh()
      core.speech.stop()
      core.chat.end()
      void core.ink.clear('stop')
      release()
      void runtime.releaseGuard()
      void driver.close()

      return
    }
    if (snapshot.state === 'paused_human') {
      watch?.pause()
      corner.control('pause')
    } else if (snapshot.state === 'idle' && !screenAway.away()) watch?.resume()
    if (!state.hud && state.source && state.binding && !state.closed) {
      controller.setPointingRecipient({ id: state.binding.conversationId, name: 'Skyberga' })
      state.source.once('closed', stop)
      idle.start()
      pointing.open()
      bindShortcut()
      const panel = ready.take(state.binding.conversationId)

      state.hud = panel
      const offEnding = core.hold.subscribe(() => state.barMoved?.())

      panel.win.once('closed', () => {
        offEnding()
        if (state.hud === panel) stop()
      })
      void panel.ready
        .then(() => {
          if (state.hud === panel && !state.closed) slidesIn(panel)
        })
        .catch(() => {
          if (state.hud === panel) stop()
        })
    }
    idle.used()
    state.hud?.follow(snapshot.overlay ? toElectron(snapshot.overlay.bounds) : null)
    // While pointing the helper keeps every click but those on the panel, so its buttons still work.
    state.hud?.setClickThrough(!state.measured)
    voice.refresh()
  })

  const detach = attachSkyberga({
    locked: () => Boolean(controller.grant()),
    liveOn: () => live.on?.() === true,
    request: live.request,
    connectionChanged: () => {
      if (state.source && !active()) stop()
      else if (connected()) {
        runtime.reconnect()
        void core.work.comeBack()
      } else runtime.disconnect()
    },
  })
  const offAuth = authSession.subscribe(() => {
    stop()
    ready.rest()
    bindShortcut()
    menu?.refresh()
  })
  const offAccess = onComputerAccessRevoked(join(core.dir, 'local-runtime'), stop)

  bindShortcut()
  menu?.refresh()

  return {
    async dispose() {
      if (state.closed) return
      state.closed = true
      stopLive?.()
      ready.drop()
      menu?.dispose()
      bar.dispose()
      corner.dispose()
      for (const off of [detach, offAuth, offAccess]) off()
      offLive?.()
      screenAway.dispose()
      watch?.dispose()
      powerMonitor.off('suspend', sleepWatch)
      voice.dispose()
      offLevel()
      offSpeech()
      asr.dispose()
      core.speech.dispose()
      results.dispose()
      requests?.dispose()
      notes?.dispose()
      live.dispose?.()
      offIpc()
      availability.dispose()
      settings.dispose()
      panelProtocol.unhandle('app')
      removeHost()
      void core.ink.dispose()
      offHud()
      offUse?.()
      offVisual()
      const pending = controller.shutdown()

      release()
      try {
        await Promise.allSettled([pending, driver.close()])
      } finally {
        core.work.dispose()
        await core.chrome.settled()
        runtime.dispose()
      }
    },
  }
}
