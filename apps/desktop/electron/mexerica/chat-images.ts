import { deleteConversation } from '../agent/conversations.ts'
import { agentAccount } from '../agent/http.ts'
import { chatImages } from '../main/local-runtime/index.ts'
import { imageScope } from '../main/mexerica/chat-images/input.ts'

import { appWindow } from './app-window.ts'

import type { IpcMainInvokeEvent, WebContents } from 'electron'

const tracked = new WeakSet<WebContents>()
const unavailable = { ok: false, reason: 'unavailable' } as const

export async function deleteConversationWithImages(sessionId: string, teamId?: string) {
  const account = await agentAccount()
  const scope = imageScope({ sessionId, teamId })

  await deleteConversation(sessionId, teamId, account)
  if (scope && account.userId) chatImages.clear({ ...account, userId: account.userId }, scope)
}

function imageWindow(event: IpcMainInvokeEvent) {
  const sender = appWindow(event)

  if (!sender) return null
  if (!tracked.has(sender)) {
    const id = sender.id
    const clear = () => chatImages.cancel(id)

    tracked.add(sender)
    sender.on('will-navigate', clear)
    sender.on('render-process-gone', clear)
    sender.once('destroyed', clear)
  }

  return sender
}

export const chatImageChannels = {
  'mexerica:imageStudioList': (event: IpcMainInvokeEvent, scope: unknown) => {
    const sender = imageWindow(event)

    return sender ? chatImages.list(scope, sender.id) : null
  },
  'mexerica:imageStudioDirectList': (event: IpcMainInvokeEvent, scope: unknown) =>
    imageWindow(event) ? chatImages.listDirect(scope) : [],
  'mexerica:imageStudioDirectPrepare': (
    event: IpcMainInvokeEvent,
    scope: unknown,
    draft: unknown,
  ) => {
    const sender = imageWindow(event)

    return sender ? chatImages.prepareDirect(sender.id, scope, draft) : unavailable
  },
  'mexerica:imageStudioPrepare': (event: IpcMainInvokeEvent, scope: unknown, draft: unknown) => {
    const sender = imageWindow(event)

    return sender ? chatImages.prepare(sender.id, scope, draft) : unavailable
  },
  'mexerica:imageStudioRun': (event: IpcMainInvokeEvent, id: unknown) => {
    const sender = imageWindow(event)

    return sender ? chatImages.run(sender.id, id) : unavailable
  },
  'mexerica:imageStudioCancel': (event: IpcMainInvokeEvent, id: unknown) => {
    const sender = imageWindow(event)

    if (sender && typeof id === 'string') chatImages.cancel(sender.id, id)
  },
  'mexerica:imageStudioRead': (event: IpcMainInvokeEvent, scope: unknown, id: unknown) =>
    imageWindow(event) ? chatImages.read(scope, id) : null,
  'mexerica:imageStudioDelete': (event: IpcMainInvokeEvent, scope: unknown, id: unknown) =>
    imageWindow(event) ? chatImages.remove(scope, id) : false,
}
