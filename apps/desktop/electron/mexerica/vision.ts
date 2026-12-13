import { BrowserWindow } from 'electron'

import { vision } from '../main/local-runtime/index.ts'

import type { IpcMainInvokeEvent } from 'electron'

function appWindow({ sender, senderFrame }: IpcMainInvokeEvent) {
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

export const visionChannels = {
  'mexerica:visionProviders': (event: IpcMainInvokeEvent) =>
    appWindow(event) ? vision.providers() : [],
  'mexerica:visionAnalyze': async (event: IpcMainInvokeEvent, input: unknown) => {
    const sender = appWindow(event)

    if (!sender) return { ok: false, reason: 'unavailable' }
    const requestId = (input as { requestId?: unknown } | null)?.requestId
    const windowId = sender.id
    const cancel = () => vision.cancel(windowId, requestId)

    sender.once('destroyed', cancel)
    sender.once('render-process-gone', cancel)
    sender.once('will-navigate', cancel)
    try {
      return await vision.analyze(windowId, input)
    } finally {
      sender.off('destroyed', cancel)
      sender.off('render-process-gone', cancel)
      sender.off('will-navigate', cancel)
    }
  },
  'mexerica:visionCancel': (event: IpcMainInvokeEvent, id: unknown) => {
    const sender = appWindow(event)

    if (sender) vision.cancel(sender.id, id)
  },
}
