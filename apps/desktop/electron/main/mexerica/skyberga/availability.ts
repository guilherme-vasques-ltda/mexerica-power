// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow, ipcMain } from 'electron'

import { AVAILABILITY_IPC } from './host-wire.ts'
import { frameOf } from './ipc.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { Availability } from './host-wire.ts'
import type { TrustedFrame } from './ipc.ts'
import type { WebContents } from 'electron'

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

/** A read for the notice beside Open Skyberga: it opens no session and sends no message. */
export function registerAvailability(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  trusted: (sender: WebContents) => TrustedFrame | undefined,
) {
  /** Why each window's last start was refused, so the answer does not wait on the server twice. */
  const refused = new WeakMap<WebContents, Availability>()

  ipcMain.handle(AVAILABILITY_IPC, async ({ sender, senderFrame }): Promise<Availability> => {
    const reason = refused.get(sender)

    refused.delete(sender)
    const win = BrowserWindow.fromWebContents(sender)
    const binding = win && frameOf(sender, senderFrame, trusted(sender)) ? core.pane(win) : null

    if (!binding) return 'failed'
    if (!core.values().enabled) return 'off'
    if (core.controller.grant()) return 'busy'

    return reason ?? core.available(binding)
  })

  return {
    async admits(sender: WebContents, binding: Parameters<typeof core.available>[0]) {
      const state = await core.available(binding)

      if (state === 'ready') refused.delete(sender)
      else refused.set(sender, state)

      return state === 'ready'
    },
    dispose: () => ipcMain.removeHandler(AVAILABILITY_IPC),
  }
}
