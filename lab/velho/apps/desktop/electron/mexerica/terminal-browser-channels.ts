// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { appWindow } from './app-window.ts'
import { readTerminalLinksEnabled, writeTerminalLinksEnabled } from './terminal-browser.ts'

import type { IpcMainInvokeEvent } from 'electron'

type TerminalLinksReply = { enabled: boolean; supported: boolean }

export const terminalBrowserSupported = (platform: NodeJS.Platform = process.platform) =>
  platform !== 'win32'

const supported = terminalBrowserSupported()

export const terminalBrowserChannels = {
  'mexerica:terminal-links:get': (event: IpcMainInvokeEvent): TerminalLinksReply =>
    appWindow(event)
      ? { enabled: readTerminalLinksEnabled(), supported }
      : { enabled: false, supported: false },
  'mexerica:terminal-links:set': (
    event: IpcMainInvokeEvent,
    enabled: unknown,
  ): TerminalLinksReply => {
    if (!appWindow(event)) return { enabled: false, supported: false }
    const next = enabled === true

    writeTerminalLinksEnabled(next)

    return { enabled: next, supported }
  },
}
