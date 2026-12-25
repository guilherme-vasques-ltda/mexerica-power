// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 310] -- Both ways a request leaves the panel stay side by side. */
import { ipcMain } from 'electron'

import { raiseWindow } from '../../../window-raise.ts'

import { BAR_IPC, HOST_IPC, INK_STATE_IPC, isPanelRequest, isVoiceUpdate } from './host-wire.ts'
import { frameOf } from './ipc.ts'
import { liveNow } from '../../skyberga/live/live-snapshot.ts'
import { sameGrant } from './safety-gate.ts'
import { matches } from './session-link.ts'
import { SETTINGS_IPC, fields } from './settings-wire.ts'

import type { PanelState, createDesktopSession } from './desktop-session.ts'
import type { TrustedFrame } from './ipc.ts'
import type { BarUpdate } from '../../../../../../packages/skyberga/src/bar.ts'
import type { LiveSnapshot, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { Pointer } from './pointing.ts'
import type { QuickRunResult } from './quick-runner.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

export type PanelHostHooks = {
  away?: () => boolean
  /** Intercepts HUD composer text in main when Quick instant commands are active. */
  onQuickText?: (text: string) => Promise<QuickRunResult> | QuickRunResult
  /** What the person pointed at went to the conversation, with or without a question. */
  onCropSent?: () => void
  /** The person clicked Skyberga in the app while the bar is already up. */
  onShow?: () => void
  /** Hears each change of Live, to say on the icon that it listens or needs the person. */
  onLive?: (listener: (snapshot: LiveSnapshot) => void) => () => void
  /** Whether "stop" said alone would pause right now. */
  hearsStop?: () => boolean
  /** The Point button, and what the bar says about pointing. */
  pointing?: Pointer
  /** The panel's microphone on this Mac. False leaves it to the voice of the conversation. */
  onVoice?: (type: 'startVoice' | 'stopVoice' | 'cancelVoice') => boolean
}

type Core = NonNullable<ReturnType<typeof createDesktopSession>>
type Trusted = (sender: WebContents) => TrustedFrame | undefined

export function panelSender(
  state: PanelState,
  { active, controller, purchase }: Core,
  trusted: Trusted,
) {
  return (from: SkybergaGrant, text: string) => {
    const context = active()
    const grant = controller.grant()
    const sender = state.source?.webContents
    const request = { type: 'send', text }

    if (
      !sender ||
      sender.isDestroyed() ||
      !isPanelRequest(request) ||
      !context ||
      !grant ||
      !sameGrant(grant, from) ||
      !matches(grant, context) ||
      !frameOf(sender, sender.mainFrame, trusted(sender))
    )
      return false
    const { teamId, conversationId } = context

    purchase.asked(text)
    sender.mainFrame.send(HOST_IPC, { teamId, conversationId, sessionId: grant.sessionId, request })

    return true
  }
}

export function registerPanelHost(
  state: PanelState,
  { active, controller, purchase, stop, crops, ink, work, hold, runtime }: Core,
  trusted: Trusted,
  hooks?: PanelHostHooks,
) {
  const offInk = ink.subscribe((visible) => {
    const hud = state.hud?.win

    if (hud && !hud.isDestroyed())
      hud.webContents.mainFrame.send(INK_STATE_IPC, { type: 'inkState', visible })
  })

  /** What the person wrote or said: done here when it is an instant command, or else sent on. */
  async function deliver({ sender, senderFrame }: IpcMainInvokeEvent, text: string) {
    const { source } = state
    const panel = state.hud?.win
    const context = active()
    const grant = controller.grant()

    if (!source || !panel || !context || !grant) return null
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
      if (result.handled) return result.ok ? null : result.error
    }
    const { teamId, conversationId } = context

    purchase.asked(text)
    source.webContents.mainFrame.send(HOST_IPC, {
      teamId,
      conversationId,
      sessionId: grant.sessionId,
      request: { type: 'send', text },
    })

    return null
  }

  let heard: { sessionId: string; now: BarUpdate['live'] } | null = null
  const bar = (): BarUpdate => ({
    ...work.activity(),
    ending: hold.current(),
    halt: work.halt(),
    hearsStop: hooks?.hearsStop?.() ?? false,
    ...(hooks?.pointing && { point: hooks.pointing.help() }),
    live: heard && heard.sessionId === controller.grant()?.sessionId ? heard.now : null,
    ...(state.hud?.frame() ?? { notch: null, home: true }),
  })
  /** For the icon in the app: how it goes, with no countdown to answer and no result to close. */
  const iconState = (): BarUpdate => ({ ...bar(), ending: null, job: null })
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

  // Only the two current main frames can exchange these messages. The isolated HUD
  // has no account API, microphone permission, or way to target another conversation.
  ipcMain.handle(HOST_IPC, async (event, request: unknown, sessionId?: unknown) => {
    const { sender, senderFrame } = event

    if (!state.hud || !state.source || !frameOf(sender, senderFrame, trusted(sender))) return null
    const context = active()
    const grant = controller.grant()

    if (!context || !grant || !matches(grant, context)) return null
    if (sender === state.source.webContents) {
      if (isPanelRequest(request) && request.type === 'cropAck') {
        if (crops.ack(request.id, request.accepted)) hooks?.onCropSent?.()

        return null
      }
      if (isPanelRequest(request) && request.type === 'barState') return iconState()
      if (isPanelRequest(request) && request.type === 'show') {
        hooks?.onShow?.()

        return null
      }
      const panel = state.hud.win

      if (sessionId !== grant.sessionId || !isVoiceUpdate(request) || panel.isDestroyed())
        return null
      if (request.type !== 'transcript' || !request.send) {
        panel.webContents.mainFrame.send(HOST_IPC, request)

        return null
      }
      const code = await deliver(event, request.text)

      if (code && !panel.isDestroyed())
        panel.webContents.mainFrame.send(HOST_IPC, { type: 'notice', code })

      return null
    }
    if (
      sender !== state.hud.win.webContents ||
      !isPanelRequest(request) ||
      request.type === 'cropAck' ||
      request.type === 'show'
    )
      return null
    if (request.type === 'context') return context.conversationId
    if (request.type === 'barState') return bar()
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
      const accessible = await guard.hudAt(point.x, point.y)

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
    if (request.type === 'point') return hooks?.pointing?.ask(request.act) ?? null
    if (request.type === 'close') return stop()
    if (request.type === 'clearInk') {
      void ink.clear('user')

      return null
    }
    if (request.type === 'send') return deliver(event, request.text)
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
    if (
      state.hud?.win.webContents !== event.sender ||
      !frameOf(event.sender, event.senderFrame, trusted(event.sender)) ||
      !fields(size, ['width', 'height']) ||
      typeof size.width !== 'number' ||
      typeof size.height !== 'number'
    )
      return
    if (![size.width, size.height].every((n) => Number.isFinite(n) && n > 0)) return
    state.hud.resizeContent({ width: size.width, height: size.height })
    state.measured = true
    if (state.binding) state.hud.setClickThrough(false)
  })

  return () => {
    offInk()
    offWork()
    offHalt()
    offLive?.()
    state.barMoved = undefined
    ipcMain.removeHandler(HOST_IPC)
    ipcMain.removeHandler(SETTINGS_IPC.resize)
  }
}
