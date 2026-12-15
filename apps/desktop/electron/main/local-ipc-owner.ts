// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow } from 'electron'

import type { IpcMainInvokeEvent } from 'electron'

export function owner(event: IpcMainInvokeEvent) {
  const contents = event.sender
  const expected = process.env.VITE_DEV_SERVER_URL || 'app://./index.html'
  const expectedUrl = new URL(expected)
  const frame = event.senderFrame
  const actual = frame ? new URL(frame.url) : null

  if (
    contents.getType() !== 'window' ||
    !BrowserWindow.fromWebContents(contents) ||
    frame !== contents.mainFrame ||
    actual?.protocol !== expectedUrl.protocol ||
    actual.host !== expectedUrl.host ||
    (actual.protocol === 'app:' && actual.pathname !== expectedUrl.pathname)
  ) {
    throw new Error('Only the desktop app can run local processes.')
  }

  return contents
}
