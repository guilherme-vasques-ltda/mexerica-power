// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcMain } from 'electron'

import { raiseWindow } from '../../../window-raise.ts'

import { BAR_IPC, HOST_IPC, INK_STATE_IPC, isPanelRequest, isVoiceUpdate } from './host-wire.ts'
import { frameOf } from './ipc.ts'
import { sameGrant } from './safety-gate.ts'
import { matches } from './session-link.ts'
import { SETTINGS_IPC, fields } from './settings-wire.ts'

import type { PanelState, createDesktopSession } from './desktop-session.ts'
import type { TrustedFrame } from './ipc.ts'
import type { BarUpdate } from '../../../../../../packages/skyberga/src/bar.ts'
import type { QuickRunResult } from './quick-runner.ts'
import type { WebContents } from 'electron'

export type PanelHostHooks = {
  /** Intercepts HUD composer text in main when Quick instant commands are active. */
  onQuickText?: (text: string) => Promise<QuickRunResult> | QuickRunResult
  /** The panel's microphone on this Mac. False leaves it to the voice of the conversation. */
  onVoice?: (type: 'startVoice' | 'stopVoice' | 'cancelVoice') => boolean
}

export function registerPanelHost(
  state: PanelState,
  {
    active,
    controller,
    stop,
    crops,
    ink,
    work,
  }: NonNullable<ReturnType<typeof createDesktopSession>>,
  trusted: (sender: WebContents) => TrustedFrame | undefined,
  hooks?: PanelHostHooks,
) {
  const offInk = ink.subscribe((visible) => {
    const hud = state.hud?.win

    if (hud && !hud.isDestroyed())
      hud.webContents.mainFrame.send(INK_STATE_IPC, { type: 'inkState', visible })
  })

  const bar = (): BarUpdate => ({
    ...work.activity(),
    ...(state.hud?.frame() ?? { notch: null, home: true }),
  })
  const showBar = () => {
    const hud = state.hud?.win

    if (hud && !hud.isDestroyed()) hud.webContents.mainFrame.send(BAR_IPC, bar())
  }
  const offWork = work.onActivity(showBar)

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
        crops.ack(request.id, request.accepted)

        return null
      }
      if (sessionId === grant.sessionId && isVoiceUpdate(request) && !state.hud.win.isDestroyed())
        state.hud.win.webContents.mainFrame.send(HOST_IPC, request)

      return null
    }
    if (
      sender !== state.hud.win.webContents ||
      !isPanelRequest(request) ||
      request.type === 'cropAck'
    )
      return null
    if (request.type === 'context') return context.conversationId
    if (request.type === 'barState') return bar()
    if (request.type === 'bar') {
      state.hud.moveBar(request.move)

      return null
    }
    if (request.type === 'close') return stop()
    if (request.type === 'clearInk') {
      void ink.clear('user')

      return null
    }
    if (request.type === 'send' && hooks?.onQuickText) {
      const source = state.source
      const result = await hooks.onQuickText(request.text)
      const current = controller.grant()

      if (
        state.source !== source ||
        state.hud?.win.webContents !== sender ||
        !current ||
        !sameGrant(grant, current) ||
        !matches(current, active()) ||
        !frameOf(sender, senderFrame, trusted(sender))
      )
        return null
      if (result.handled) return result.ok ? null : result.error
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
    if (state.binding)
      state.hud.setClickThrough(controller.snapshot(state.binding)?.state === 'pointing')
  })

  return () => {
    offInk()
    offWork()
    state.barMoved = undefined
    ipcMain.removeHandler(HOST_IPC)
    ipcMain.removeHandler(SETTINGS_IPC.resize)
  }
}
