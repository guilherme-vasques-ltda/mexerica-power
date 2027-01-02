// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 308] -- Every quick command reaches the window through the same checks. */
// Desktop main-process hooks wiring HUD `clearInk` and Quick instant-command interception.
import { desktopApps } from './windows-apps.ts'
import { executorKeys, isQuickShortcut, quickScrollInput } from './quick-input.ts'
import { asksAgain, NOT_REPEATED, repeats } from './again.ts'
import { ordinaryWebDestination } from './browser-page.ts'
import { createQuickScroll } from './quick-scroll.ts'
import { clickHere } from './click-here.ts'
import { pointAtText } from './point-text.ts'
import { createQuickRunner, refusal } from './quick-runner.ts'
import { sameSurface } from './safety-gate.ts'
import { effectiveQuickSettings } from './settings-wire.ts'
import { withoutFillers } from './voice/fillers.ts'
import { changeSetting, undoLast, undoSetting } from './undo-last.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { LocalVoiceControlAction } from './voice/control.ts'
import type { PutBackInput, WindowInput } from './live-keys.ts'
import type { MacSettings } from './mac-settings.ts'
import type { QuickRunError, QuickRunResult } from './quick-runner-types.ts'
import type { Surface } from './safety-gate.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { Shell } from 'electron'

/** The quick command just given. Without `text` there is nothing sure to repeat. */
type Last = {
  /** Null while the command is still going, or when it broke. */
  sessionId: string | null
  text: string | null
}

/**
 * Builds main-process panel hooks for Quick mode. When `quick.enabled` or `quick.instant` is off,
 * `onQuickText` returns false immediately and HUD messages flow unchanged to the model.
 */
export function createQuickHostHooks(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  loadShell: () => Promise<Pick<Shell, 'openExternal'>> = () =>
    import('electron').then(({ shell }) => shell),
  apps: Pick<ReturnType<typeof desktopApps>, 'resolve' | 'open'> = desktopApps(core.root, () =>
    core.values().userApps.map(({ bundleId }) => bundleId),
  ),
  platform: NodeJS.Platform = process.platform,
  settings: Pick<MacSettings, 'change' | 'undo'> = core.settings,
  direct?: Parameters<typeof createQuickScroll>[1],
) {
  const quick = () => effectiveQuickSettings(core.values())
  let last: Last | null = null
  let turn = 0
  let pendingUrl: AbortController | undefined
  const scrolling = createQuickScroll(core, direct, () => turn)
  /** "Stop" is the end of a scroll that goes on. Anything else in course is paused. */
  const pause = () => {
    if (!scrolling.stop()) core.work.pause()
  }
  const unsupported = { ok: false, error: 'quick_unsupported' } as const

  /** Rechecks grant, mode, preferences and the admitted window, then sends one closed input. */
  async function sendInput(
    input: WindowInput | PutBackInput,
    surface: Surface,
    grant: SkybergaGrant,
    signal: AbortSignal,
  ): Promise<{ ok: boolean; error?: QuickRunError }> {
    if (platform !== 'darwin' && platform !== 'win32') return unsupported
    if (grant.mode !== 'act') return { ok: false, error: 'quick_not_allowed' }
    const seen = await core.lookInFront(signal)
    const flags = quick()

    if (!seen || signal.aborted || !core.current(grant) || !flags.enabled || !flags.instant)
      return { ok: false, error: 'quick_stale_target' }
    const admitted = core.runtime.checkCapture(grant, seen)

    if (admitted.kind !== 'allowed') return { ok: false, error: refusal(admitted.kind) }
    if (!sameSurface(surface, admitted.surface)) return { ok: false, error: 'quick_stale_target' }
    const outcome = await core.runtime.quickInput(
      grant,
      input,
      { appPid: surface.appPid, windowId: surface.windowId, surfaceIdentity: surface.identity },
      signal,
    )

    if (outcome === 'refused') return { ok: false, error: 'quick_stale_target' }

    return outcome === 'sent' ? { ok: true } : unsupported
  }
  const runner = createQuickRunner({
    platform,
    supports: (kind) =>
      kind === 'clear' ||
      kind === 'control' ||
      kind === 'open_url' ||
      kind === 'invalid_url' ||
      kind === 'open_app' ||
      kind === 'scroll' ||
      kind === 'tab' ||
      kind === 'zoom' ||
      ((kind === 'volume' || kind === 'setting') && platform === 'darwin') ||
      kind === 'history' ||
      kind === 'find',
    flags: () => {
      const eff = quick()

      return { quick: eff.enabled, instant: eff.instant, instantInShow: eff.instantInShow }
    },
    session: () => {
      const grant = core.controller.grant()
      const ctx = core.active()

      if (!grant || !ctx) return null
      const snap = core.controller.snapshot({
        userId: ctx.userId,
        deviceId: ctx.deviceId,
        conversationId: ctx.conversationId,
      })

      if (!snap || snap.state === 'stopped') return null

      return { grant, paused: snap.state === 'paused_human', screenLocked: false }
    },
    inspectSurface: async () => {
      const grant = core.controller.grant()
      const signal = grant && core.controller.signalFor(grant)
      const mine = turn
      const seen = signal ? await core.lookInFront(signal) : null
      // Whatever was asked meanwhile, such as "cancel", had nothing started yet to stop.
      const sample = mine === turn ? seen : null

      return sample ? { kind: 'allowed', surface: sample } : { kind: 'unavailable' }
    },
    safetyCheck: (_intent, grant, seen) => core.runtime.checkCapture(grant, seen),
    clearInk: () => core.ink.clear('user'),
    pauseSession: pause,
    resumeSession: () => core.work.resume(),
    stopSession: () => core.stop(),
    cancelPending: () => {
      scrolling.stop()
      pendingUrl?.abort()
    },
    changeSetting: (step, grant) => changeSetting(settings, step, core.controller.signalFor(grant)),
    undoSetting: (grant) => undoSetting(settings, core.undo, core.controller.signalFor(grant)),
    scroll: async ({ surface, grant, signal, keep, ...scroll }) => {
      if (keep) return platform === 'darwin' ? scrolling.start(scroll, surface, grant) : unsupported
      const input = quickScrollInput(scroll)

      return input ? sendInput(input, surface, grant, signal) : unsupported
    },
    pressKeys: async ({ shortcut, surface, grant, signal }) => {
      if (shortcut === 'cmd+w') return scrolling.closeTab(surface, grant, signal)
      const undone =
        shortcut === 'cmd+z' &&
        (await undoLast(core.undo, (input) => sendInput(input, surface, grant, signal), signal))

      if (undone) return undone
      const keys = executorKeys(shortcut)

      return isQuickShortcut(keys)
        ? sendInput({ action: 'keys', keys }, surface, grant, signal)
        : unsupported
    },
    findInPage: async ({ query, surface, grant, signal }) => {
      const opened = await sendInput({ action: 'keys', keys: 'cmd+f' }, surface, grant, signal)

      // The find field may not take focus in time, so the query is never written anywhere.
      return opened.ok && query ? { ok: false, error: 'quick_find_term_not_written' } : opened
    },
    resolveApp: (name) => apps.resolve(name),
    openApp: async (app, grant, signal) => {
      const admitted = core.runtime.checkOpen(grant)

      if (admitted.kind !== 'allowed') return { ok: false, error: refusal(admitted.kind) }
      const flags = quick()

      if (
        signal.aborted ||
        grant.mode !== 'act' ||
        !core.current(grant) ||
        !flags.enabled ||
        !flags.instant
      )
        return { ok: false, error: 'quick_stale_target' }
      if (app.sensitive || app.ownApp) return { ok: false, error: 'quick_protected_app' }
      try {
        await apps.open(app)

        return { ok: true }
      } catch {
        return { ok: false, error: 'quick_unsupported' }
      }
    },
    openUrl: async (url, grant, signal) => {
      const before = core.runtime.checkOpen(grant)

      if (before.kind !== 'allowed') return { ok: false, error: refusal(before.kind) }
      if (!ordinaryWebDestination(url)) return { ok: false, error: 'quick_protected_app' }
      pendingUrl?.abort()
      const opening = new AbortController()

      pendingUrl = opening
      try {
        const front = await core.driver.probe(signal)
        const shell = await loadShell()
        const now = await core.driver.probe(signal)
        const flags = quick()

        if (
          opening.signal.aborted ||
          signal.aborted ||
          !core.current(grant) ||
          !flags.enabled ||
          !flags.instant
        )
          return { ok: false, error: 'quick_stale_target' }
        const sameFront = front && now ? sameSurface(front, now) : front === now

        if (core.runtime.checkOpen(grant).kind !== 'allowed' || !sameFront)
          return { ok: false, error: 'quick_stale_target' }
        if (!ordinaryWebDestination(url)) return { ok: false, error: 'quick_protected_app' }
        await shell.openExternal(url)

        return { ok: true }
      } catch {
        return { ok: false, error: 'quick_unsupported' }
      } finally {
        if (pendingUrl === opening) pendingUrl = undefined
      }
    },
    requestLabelApproval: async () => 'cancelled',
    clickLabel: async () => ({ ok: false, error: 'quick_unsupported' }),
  })

  /** What "again" may do after this: the same once more, or refuse. Null leaves it to the Bot. */
  function remember(sessionId: string, text: string, result: QuickRunResult, before: Last | null) {
    if (!result.handled) return null
    // Pausing or clearing in between is no command to repeat, and what came before is over.
    if (result.intent === 'control' || result.intent === 'clear')
      return before && { sessionId, text: null }

    return {
      sessionId,
      text: result.ok && result.intent !== 'point' && repeats(result.intent) ? text : null,
    }
  }

  async function onQuickText(asked: string): Promise<QuickRunResult> {
    const said = withoutFillers(asked)

    if (scrolling.pace(said)) return { handled: true, ok: true, intent: 'scroll' }
    const again = asksAgain(said)
    const session = () => core.controller.grant()?.sessionId
    const before = last && (last.sessionId === null || last.sessionId === session()) ? last : null

    if (again && !before) return { handled: false }
    // The Bot would take "again" for its own last task, and send something twice.
    if (again && !before?.text) return NOT_REPEATED
    const text = (again && before?.text) || said
    const mine = ++turn

    if (!scrolling.gives(text)) {
      last = null

      return { handled: false }
    }
    // Until this one is over, and if it breaks, there is nothing sure to repeat.
    last = { sessionId: null, text: null }
    const result: QuickRunResult = (await pointAtText(core, text))
      ? { handled: true, ok: true, intent: 'point' }
      : ((await clickHere(core, text, undefined, () => mine === turn)) ?? (await runner.run(text)))

    if (mine === turn) {
      const sessionId = result.handled ? session() : undefined

      last = sessionId ? remember(sessionId, text, result, before) : null
    }

    return again && !result.handled ? NOT_REPEATED : result
  }

  return {
    onQuickText,
    /** Something went to the conversation: "again" is about that now. */
    forget({ blockRepeat = false } = {}) {
      scrolling.stop()
      turn++
      last = blockRepeat
        ? { sessionId: core.controller.grant()?.sessionId ?? null, text: null }
        : null
    },
    /** Works even with instant commands off. False when there is nothing paused to continue. */
    async control(action: LocalVoiceControlAction): Promise<boolean> {
      turn++
      if (last) last = { ...last, text: null }
      if (action === 'clear') await core.ink.clear('user')
      else if (action === 'pause') pause()
      else if (action === 'resume') {
        if (!core.work.paused()) return false
        await core.work.resume()
      } else if (action === 'stop') core.stop()
      else {
        scrolling.stop()
        pendingUrl?.abort()
      }

      return true
    },
  }
}
