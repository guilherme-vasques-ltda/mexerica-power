// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { appWindow } from './app-window.ts'
import { readTerminalLinksEnabled, writeTerminalLinksEnabled } from './terminal-browser.ts'

import type { IpcMainInvokeEvent } from 'electron'

export const terminalBrowserChannels = {
  'mexerica:terminal-links:get': (event: IpcMainInvokeEvent): { enabled: boolean } =>
    appWindow(event) ? { enabled: readTerminalLinksEnabled() } : { enabled: false },
  'mexerica:terminal-links:set': (
    event: IpcMainInvokeEvent,
    enabled: unknown,
  ): { enabled: boolean } => {
    if (!appWindow(event)) return { enabled: false }
    const next = enabled === true

    writeTerminalLinksEnabled(next)

    return { enabled: next }
  },
}
