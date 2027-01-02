// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow, ipcMain } from 'electron'

import { ASKED_IPC, AVAILABILITY_IPC, CHAT_IPC, OPENING_IPC } from './host-wire.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { Asked, Availability } from './host-wire.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

type CloudCheck = {
  connected: () => boolean
  request: () => Promise<Response>
  offer: (liveProviders: unknown) => void
}

/** Asks the server whether Skyberga can open here, and says which thing is in the way. */
export async function cloudAvailability({
  connected,
  request,
  offer,
}: CloudCheck): Promise<Availability> {
  if (!connected()) return 'offline'
  try {
    const response = await request()

    if (response.status === 404) return 'not_offered'
    // 403: not chosen for this conversation, or the server has not seen it come back yet.
    // 409: it dropped while the server was asking it.
    if (response.status === 403 || response.status === 409) return 'not_seen'
    if (!response.ok) return 'unreachable'
    const result = (await response.json()) as { enabled?: boolean; liveProviders?: unknown }

    offer(result.liveProviders)

    return result.enabled === true ? 'ready' : 'not_offered'
  } catch {
    return connected() ? 'unreachable' : 'offline'
  }
}

/** What the app asks before it opens Skyberga, and for the notice when it could not. */
export function registerAvailability(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  appUrl: () => string,
  /** The pill shows itself at the click, while the server is asked, and goes if nothing opens. */
  pill: { show: () => void; giveUp: () => void },
  /** What the menu bar or the shortcut wants from the window that asks. */
  asked: () => Asked | null = () => null,
) {
  /** Why each window's last start was refused, so the answer does not wait on the server twice. */
  const refused = new WeakMap<WebContents, Availability>()
  /** The team each window last asked to open it in. */
  const teams = new WeakMap<WebContents, string>()

  /** Only a window of the app itself, and never the panel. */
  function windowOf({ sender, senderFrame }: IpcMainInvokeEvent) {
    return senderFrame && senderFrame === sender.mainFrame && senderFrame.url === appUrl()
      ? BrowserWindow.fromWebContents(sender)
      : null
  }
  /** What is in the way before the server is asked anything. */
  function inTheWay(): Availability | null {
    if (!core.values().enabled) return 'off'

    return core.controller.grant() ? 'busy' : null
  }

  ipcMain.handle(ASKED_IPC, (event) => (windowOf(event) ? asked() : null))
  ipcMain.handle(OPENING_IPC, (event) => {
    if (windowOf(event) && !inTheWay()) pill.show()
  })
  // Skyberga's own conversation in the team on screen: its id, or why there is none.
  ipcMain.handle(CHAT_IPC, async (event, teamId: unknown) => {
    const win = windowOf(event)

    if (!win || typeof teamId !== 'string' || !/^[\w-]{1,128}$/.test(teamId))
      return { refused: 'failed' }
    const reason = inTheWay()

    if (reason) return { refused: reason }
    teams.set(event.sender, teamId)
    pill.show()
    const chat = await core.openChat(win, teamId)

    if (typeof chat !== 'string') return { conversationId: chat.conversationId }
    pill.giveUp()

    return { refused: chat }
  })
  ipcMain.handle(AVAILABILITY_IPC, async (event): Promise<Availability> => {
    const { sender } = event
    const reason = refused.get(sender)

    pill.giveUp()
    refused.delete(sender)
    const win = windowOf(event)

    if (!win) return 'failed'
    const blocked = inTheWay()

    if (blocked || reason) return blocked ?? reason!
    const teamId = teams.get(sender)
    // It may not have been reached when it was asked for, so this is also how it comes back.
    const chat = core.pane(win) ?? (teamId ? await core.openChat(win, teamId) : 'failed')

    return typeof chat === 'string' ? chat : core.available(chat)
  })

  return {
    async admits(sender: WebContents, binding: Parameters<typeof core.available>[0]) {
      const state = await core.available(binding)

      if (state === 'ready') refused.delete(sender)
      else refused.set(sender, state)

      return state === 'ready'
    },
    dispose: () => {
      ipcMain.removeHandler(AVAILABILITY_IPC)
      ipcMain.removeHandler(CHAT_IPC)
      ipcMain.removeHandler(OPENING_IPC)
      ipcMain.removeHandler(ASKED_IPC)
    },
  }
}
