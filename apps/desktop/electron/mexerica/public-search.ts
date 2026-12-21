import { agentAccount, callJson } from '../agent/http.ts'
import { createPublicSearch } from '../main/mexerica/public-search/offers.ts'

import { appWindow } from './app-window.ts'

import type { IpcMainInvokeEvent, WebContents } from 'electron'

const search = createPublicSearch({
  call: (method, route, body) => callJson(method, route, body),
  account: async () => {
    const { api, userId } = await agentAccount()

    return JSON.stringify([api, userId ?? null])
  },
})
const tracked = new WeakSet<WebContents>()
const unavailable = { ok: false, reason: 'unavailable' } as const

function searchWindow(event: IpcMainInvokeEvent) {
  const sender = appWindow(event)

  if (!sender) return null
  if (!tracked.has(sender)) {
    const id = sender.id
    const forget = () => search.forget(id)

    tracked.add(sender)
    sender.on('will-navigate', forget)
    sender.on('render-process-gone', forget)
    sender.once('destroyed', forget)
  }

  return sender
}

/** The public search's channels, spread into the agent ones (agent-channels.ts). */
export const publicSearchChannels = {
  'mexerica:publicSearchAvailable': (event: IpcMainInvokeEvent, scope: unknown) =>
    searchWindow(event) ? search.available(scope) : false,
  'mexerica:publicSearchPreview': (event: IpcMainInvokeEvent, scope: unknown, request: unknown) => {
    const sender = searchWindow(event)

    return sender ? search.preview(sender.id, scope, request) : unavailable
  },
  'mexerica:publicSearchConfirm': (
    event: IpcMainInvokeEvent,
    scope: unknown,
    request: unknown,
    offerId: unknown,
  ) => {
    const sender = searchWindow(event)

    return sender ? search.confirm(sender.id, scope, request, offerId) : unavailable
  },
}
