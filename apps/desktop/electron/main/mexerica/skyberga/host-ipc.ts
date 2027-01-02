// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 379] -- Both ways a request leaves the panel stay side by side. */
import { ipcMain } from 'electron'

import { raiseWindow } from '../../../window-raise.ts'

import { BAR_IPC, HOST_IPC, INK_STATE_IPC, isPanelRequest, isVoiceUpdate } from './host-wire.ts'
import { frameOf } from './ipc.ts'
import { liveNow } from '../../skyberga/live/live-snapshot.ts'
import { sameGrant } from './safety-gate.ts'
import { matches } from './session-link.ts'
import { SETTINGS_IPC, fields } from './settings-wire.ts'
import { toScreen } from './windows-places.ts'
import { isWatchRequest } from '../../../../../../packages/skyberga/src/watch.ts'

import type { PanelState, createDesktopSession } from './desktop-session.ts'
import type { TrustedFrame } from './ipc.ts'
import type { BarSaved, BarUpdate } from '../../../../../../packages/skyberga/src/bar.ts'
import type { LiveSnapshot, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { VoiceState } from '../../../../../../packages/skyberga/src/voice-state.ts'
import type { Pointer } from './pointing.ts'
import type { NumbersBar } from './numbers/host.ts'
import type { QuickRunResult } from './quick-runner.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

export type PanelHostHooks = {
  away?: () => boolean
  /** Intercepts HUD composer text in main when Quick instant commands are active. */
  onQuickText?: (text: string) => Promise<QuickRunResult> | QuickRunResult
  /** The person clicked Skyberga in the app while the bar is already up. */
  onShow?: () => void
  /** Hears each change of Live, to say on the icon that it listens or needs the person. */
  onLive?: (listener: (snapshot: LiveSnapshot) => void) => () => void
  /** Whether "stop" said alone would pause right now. */
  hearsStop?: () => boolean
  /** The one state every screen shows. */
  voice?: (live: BarUpdate['live']) => VoiceState
  /** The Point button, and what the bar says about pointing. */
  pointing?: Pointer
  /** The numbers to choose a control by, and the buttons of the bar about them. */
  numbers?: NumbersBar
  /** The saved request being done again, for the bar. */
  saved?: () => BarSaved | null
  watch?: Pick<
    ReturnType<typeof import('./watch/host.ts').createWatchHost>,
    'frame' | 'command' | 'text'
  >
  /** Continue, while a saved request waits for a password. */
  onCarryOn?: () => void
  /** The panel's microphone on this Mac. False leaves it to the voice of the conversation. */
  onVoice?: (type: 'startVoice' | 'stopVoice' | 'cancelVoice') => boolean
}

type Core = NonNullable<ReturnType<typeof createDesktopSession>>
type Trusted = (sender: WebContents) => TrustedFrame | undefined

/** What the person asked of Skyberga goes to its own conversation, never to a Bot's. */
export function panelSender({ active, controller, purchase, chat }: Core) {
  return (from: SkybergaGrant, text: string, spoken = false) => {
    const context = active()
    const grant = controller.grant()

    if (
      !isPanelRequest({ type: 'send', text }) ||
      !context ||
      !grant ||
      !sameGrant(grant, from) ||
      !matches(grant, context)
    )
      return false
    purchase.asked(text)
    chat.ask(context, text, spoken)

    return true
  }
}

export function registerPanelHost(
  state: PanelState,
  { active, controller, purchase, stop, chat, ink, work, hold, runtime }: Core,
  trusted: Trusted,
  hooks?: PanelHostHooks,
) {
  const offInk = ink.subscribe((visible) => {
    const hud = state.hud?.win

    if (hud && !hud.isDestroyed())
      hud.webContents.mainFrame.send(INK_STATE_IPC, { type: 'inkState', visible })
  })

  const offUnconfirmed = hold.onUnconfirmed(() => {
    const hud = state.hud?.win

    if (hud && !hud.isDestroyed())
      hud.webContents.mainFrame.send(HOST_IPC, { type: 'notice', code: 'yes_unconfirmed' })
  })
  /** The question in view when the microphone button was last pressed, for the voice of the account. */
  let pressing: string | null = null
  /**
   * The same, once the chat is recording that press. Until then, what comes is the text of an
   * earlier one. After it, the chat drops the earlier ones.
   */
  let pressed: string | null = null

  /** What the person wrote or said: done here when it is an instant command, or else sent on. */
  async function deliver(
    { sender, senderFrame }: IpcMainInvokeEvent,
    text: string,
    /** The question a yes in these words is for. */
    about: string | null,
  ) {
    const { source } = state
    const panel = state.hud?.win
    const context = active()
    const grant = controller.grant()

    if (!source || !panel || !context || !grant) return null
    // Something else than yes or no is a new request, and the question ended as a no.
    const said = hold.hear(text, about)

    if (said === 'answered') return null
    if (await hooks?.watch?.text(text)) return null
    if (hooks?.onQuickText) {
      const result = await hooks.onQuickText(text)
      const current = controller.grant()

      if (
        state.source !== source ||
        state.hud?.win !== panel ||
        !current ||
        !sameGrant(grant, current) ||
        !matches(current, active()) ||
        !frameOf(sender, senderFrame, trusted(sender))
      )
        return null
      if (result.handled) return result.ok ? (result.notice ?? null) : result.error
    }
    purchase.asked(text)
    chat.ask(context, text)

    return null
  }

  let heard: { sessionId: string; now: BarUpdate['live'] } | null = null
  const liveHere = () =>
    heard && heard.sessionId === controller.grant()?.sessionId ? heard.now : null
  const bar = (): BarUpdate => {
    const saved = hooks?.saved?.()
    const watch = hooks?.watch?.frame()

    return {
      ...work.activity(),
      ...(saved && { saved }),
      ...hooks?.numbers?.bar(),
      ...(watch && { watch }),
      ending: hold.current(),
      halt: work.halt(),
      hearsStop: hooks?.hearsStop?.() ?? false,
      ...(hooks?.pointing && { point: hooks.pointing.help() }),
      live: liveHere(),
      ...(hooks?.voice && { voice: hooks.voice(liveHere()) }),
    }
  }
  /** For the icon in the app: how it goes, with no countdown to answer and no result to close. */
  const iconState = (): BarUpdate => {
    const { watch: _watch, ...publicBar } = bar()

    return { ...publicBar, ending: null, job: null }
  }
  const showBar = () => {
    const hud = state.hud?.win
    const app = state.source?.webContents

    if (hud && !hud.isDestroyed()) hud.webContents.mainFrame.send(BAR_IPC, bar())
    if (app && !app.isDestroyed() && frameOf(app, app.mainFrame, trusted(app)))
      app.mainFrame.send(BAR_IPC, iconState())
  }
  const offWork = work.onActivity(showBar)
  const offHalt = work.onHaltChange(showBar)
  const offLive = hooks?.onLive?.((snapshot) => {
    const { sessionId } = snapshot
    const now = liveNow(snapshot)

    // It speaks up for each sound and each cent. Only a change of state is news here.
    if (heard?.sessionId === sessionId && heard.now === now) return
    heard = { sessionId, now }
    showBar()
  })
  let checking: string | undefined

  state.barMoved = showBar
  state.voice = () => hooks?.voice?.(liveHere())

  // Only the two current main frames can exchange these messages. The isolated HUD
  // has no account API, microphone permission, or way to target another conversation.
  ipcMain.handle(HOST_IPC, async (event, request: unknown, sessionId?: unknown) => {
    const { sender, senderFrame } = event

    if (state.ready?.of(event)) return state.ready.answer(request)
    if (!state.hud || !state.source || !frameOf(sender, senderFrame, trusted(sender))) return null
    const context = active()
    const grant = controller.grant()

    if (!context || !grant || !matches(grant, context)) return null
    if (sender === state.source.webContents) {
      if (isPanelRequest(request) && request.type === 'barState') return iconState()
      if (isPanelRequest(request) && request.type === 'show') {
        hooks?.onShow?.()

        return null
      }
      const panel = state.hud.win

      if (sessionId !== grant.sessionId || !isVoiceUpdate(request) || panel.isDestroyed())
        return null
      if (request.type === 'phase' && request.phase === 'recording') pressed = pressing
      if (request.type !== 'transcript' || !request.send) {
        panel.webContents.mainFrame.send(HOST_IPC, request)

        return null
      }
      const code = await deliver(event, request.text, pressed)

      if (code && !panel.isDestroyed())
        panel.webContents.mainFrame.send(HOST_IPC, { type: 'notice', code })

      return null
    }
    if (sender !== state.hud.win.webContents || !isPanelRequest(request) || request.type === 'show')
      return null
    if (request.type === 'context') return context.conversationId
    if (request.type === 'barState') return bar()
    if (isWatchRequest(request)) return hooks?.watch?.command(request)
    if (request.type === 'carryOn') {
      hooks?.onCarryOn?.()

      return null
    }
    if (request.type === 'holdYes') return hold.accept(request.id)
    if (request.type === 'holdCancel') return hold.cancel(request.id)
    if (request.type === 'holdHidden') return hold.unavailable(request.id)
    if (request.type === 'holdShown') {
      const { id, check, x, y } = request
      const current = hold.current()

      if (!current || current.id !== id || current.check !== check || checking === check)
        return null
      checking = check
      const panel = state.hud
      const point = panel.buttonAt(x, y)
      const guard = runtime.guard
      const ready = () => {
        const now = controller.grant()
        const snapshot = controller.snapshot(context)

        return (
          state.measured &&
          !hooks?.away?.() &&
          panel === state.hud &&
          panel.shown() &&
          guard &&
          guard === runtime.guard &&
          !guard.blockingReason() &&
          now &&
          sameGrant(now, grant) &&
          matches(now, active()) &&
          snapshot &&
          (snapshot.state === 'idle' || snapshot.state === 'error') &&
          frameOf(sender, senderFrame, trusted(sender))
        )
      }

      if (!point || !guard || !ready()) return hold.unavailable(id)
      const at = toScreen(point)
      const accessible = await guard.hudAt(at.x, at.y)

      if (hold.current()?.check !== check) return null
      if (!accessible || !ready()) return hold.unavailable(id)
      const again = panel.buttonAt(x, y)

      if (!again || again.x !== point.x || again.y !== point.y) return hold.unavailable(id)
      hold.shown(id, check)

      return null
    }
    if (request.type === 'bar') {
      state.hud.moveBar(request.move)

      return null
    }
    // The box for the number takes the keyboard, which a click alone does not give this window.
    if (request.type === 'numbers')
      return request.act === 'type'
        ? (state.hud.setFocus('composer') ?? null)
        : (hooks?.numbers?.ask(request.act) ?? null)
    if (request.type === 'point') {
      if (!hooks?.pointing) return null
      if (process.platform === 'win32' && request.act === 'start') state.hud.setFocus('passive')

      return hooks.pointing.ask(request.act)
    }
    if (request.type === 'close') return stop()
    if (request.type === 'clearInk') {
      void ink.clear('user')

      return null
    }
    if (request.type === 'send') {
      // The steps act on the window below, which on Windows lost the keyboard to the bar.
      if (process.platform === 'win32') state.hud.setFocus('passive')
      if (process.platform === 'linux') runtime?.guard?.giveBackX11()

      return deliver(event, request.text, request.about ?? null)
    }
    // A click alone never gives this window the keyboard.
    if (request.type === 'takeFocus')
      return state.hud.win.isFocused() ? null : state.hud.setFocus('composer')
    if (request.type === 'startVoice') {
      pressing = hold.inView()
      pressed = null
    }
    if (
      (request.type === 'startVoice' ||
        request.type === 'stopVoice' ||
        request.type === 'cancelVoice') &&
      hooks?.onVoice?.(request.type)
    )
      return null
    if (request.type === 'releaseFocus') return state.hud.setFocus('passive')
    if (request.type === 'settings') raiseWindow(state.source)
    const { teamId, conversationId } = context

    state.source.webContents.mainFrame.send(HOST_IPC, {
      teamId,
      conversationId,
      sessionId: grant.sessionId,
      request,
    })

    return null
  })
  ipcMain.handle(SETTINGS_IPC.resize, (event, size: unknown) => {
    const { sender, senderFrame } = event
    const waits = state.ready?.of(event)
    const panel =
      waits ??
      (state.hud?.win.webContents === sender && frameOf(sender, senderFrame, trusted(sender))
        ? state.hud
        : undefined)

    if (
      !panel ||
      !fields(size, ['width', 'height']) ||
      typeof size.width !== 'number' ||
      typeof size.height !== 'number'
    )
      return
    if (![size.width, size.height].every((n) => Number.isFinite(n) && n > 0)) return
    panel.resizeContent({ width: size.width, height: size.height })
    if (waits) return
    const first = !state.measured

    state.measured = true
    if (state.binding) panel.setClickThrough(false)
    if (first) state.settled?.()
  })

  return () => {
    offInk()
    offUnconfirmed()
    offWork()
    offHalt()
    offLive?.()
    state.barMoved = undefined
    state.voice = undefined
    ipcMain.removeHandler(HOST_IPC)
    ipcMain.removeHandler(SETTINGS_IPC.resize)
  }
}
