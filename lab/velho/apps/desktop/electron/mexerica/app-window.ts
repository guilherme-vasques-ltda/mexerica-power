import { BrowserWindow } from 'electron'

import type { IpcMainInvokeEvent } from 'electron'

export function engineWindow({ sender, senderFrame }: IpcMainInvokeEvent) {
  return Boolean(
    senderFrame &&
    senderFrame === sender.mainFrame &&
    BrowserWindow.fromWebContents(sender) &&
    senderFrame.url.split(/[?#]/u)[0] === 'app://./index.html',
  )
}

export function appWindow({ sender, senderFrame }: IpcMainInvokeEvent) {
  const page = new URL(process.env.VITE_DEV_SERVER_URL ?? 'app://./index.html')
  const actual = senderFrame && URL.parse(senderFrame.url)

  if (
    !actual ||
    senderFrame !== sender.mainFrame ||
    sender.getType() !== 'window' ||
    !BrowserWindow.fromWebContents(sender) ||
    actual.protocol !== page.protocol ||
    actual.host !== page.host ||
    (actual.protocol === 'app:' && actual.pathname !== page.pathname)
  )
    return null

  return sender
}
