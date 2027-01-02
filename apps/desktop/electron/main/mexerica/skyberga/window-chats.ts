// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { call } from '../../../atlas/client.ts'
import { authSession } from '../../../auth-session.ts'
import { activeLocaleCode } from '../../i18n.ts'
import { getLocalRuntimeState } from '../../local-runtime/index.ts'

import { openOwnChat } from './own-chat.ts'

import type { BrowserWindow } from 'electron'
import type { PanelState } from './desktop-session.ts'
import type { Binding } from './session-link.ts'

type Options = {
  state: PanelState
  connected: () => boolean
  /** Whether a session is open on this Mac. */
  live: () => boolean
  appUrl: () => string
}

/** Skyberga's own conversation, as each window of the app opened it. */
export function ownChats({ state, connected, live, appUrl }: Options) {
  const chats = new WeakMap<BrowserWindow, Binding>()
  /** The conversations whose server takes what a saved request did not find. */
  const helped = new Set<string>()

  return {
    takesHelp: (conversationId: string) => helped.has(conversationId),
    /** Where the window's Skyberga is. It stays there, whatever the window shows meanwhile. */
    pane(this: void, win: BrowserWindow): Binding | null {
      const { userId, token } = authSession.context()
      const chat = chats.get(win)

      if (
        state.closed ||
        !token ||
        !chat ||
        chat.userId !== userId ||
        chat.deviceId !== getLocalRuntimeState().deviceId ||
        win.isDestroyed() ||
        win.webContents.getURL() !== appUrl()
      )
        return null

      // One session on this Mac: another window has none of its own to show.
      return live() && state.source !== win ? null : chat
    },
    /** Opens this Mac's Skyberga conversation in the team, or says what is in the way. */
    async openChat(this: void, win: BrowserWindow, teamId: string) {
      const { userId } = authSession.context()
      const { deviceId } = getLocalRuntimeState()

      if (!userId || !deviceId || !connected()) return 'offline' as const
      const opened = await openOwnChat(call, { teamId, deviceId, locale: activeLocaleCode() })

      if ('refused' in opened) return connected() ? opened.refused : ('offline' as const)
      const chat: Binding = {
        userId,
        deviceId,
        teamId,
        conversationId: opened.conversationId,
        ...(opened.planningAi && { planningAi: opened.planningAi }),
      }

      if (opened.savedHelp) helped.add(chat.conversationId)
      else helped.delete(chat.conversationId)
      if (!live()) chats.set(win, chat)

      return chat
    },
  }
}
