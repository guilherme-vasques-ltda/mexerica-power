import { AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  QuickQuestionContinueRequest,
  QuickQuestionRequest,
} from '../../shared/mexerica/quick-question.ts'
import type { IpcMainInvokeEvent } from 'electron'

const PATH = '/mexerica-quick-question'
/** A search, two page reads and the AI: longer than the server gives all of them. */
const ASK_TIMEOUT_MS = 180_000

/** One entry per window and question: panes of one window ask side by side. */
const requests = new Map<string, AbortController>()
const keyOf = (event: IpcMainInvokeEvent, id: string) => `${String(event.sender.id)}:${id}`

export const quickQuestionChannels = {
  'mexerica:quickQuestionOffer': async (_event: unknown, teamId: string) => {
    try {
      return await callJson<unknown>('GET', `${PATH}?${new URLSearchParams({ teamId }).toString()}`)
    } catch (error) {
      if (error instanceof AtlasHttpError && error.status === 404) return null
      throw error
    }
  },
  'mexerica:askQuickQuestion': async (event: IpcMainInvokeEvent, request: QuickQuestionRequest) => {
    const key = keyOf(event, request.id)
    const controller = new AbortController()

    requests.set(key, controller)
    // Closed or reloaded, the window that asked has nowhere to show the answer.
    const gone = () => controller.abort()

    event.sender.once('destroyed', gone).once('did-navigate', gone)
    try {
      return await callJson<unknown>(
        'POST',
        PATH,
        request,
        ASK_TIMEOUT_MS,
        undefined,
        controller.signal,
      )
    } finally {
      event.sender.removeListener('destroyed', gone).removeListener('did-navigate', gone)
      if (requests.get(key) === controller) requests.delete(key)
    }
  },
  'mexerica:cancelQuickQuestion': (event: IpcMainInvokeEvent, id: string) => {
    requests.get(keyOf(event, id))?.abort()
  },
  /** The rest of a page already read. A missing route is a refusal, not silence. */
  'mexerica:continueQuickQuestion': (
    _event: IpcMainInvokeEvent,
    request: QuickQuestionContinueRequest,
  ) => callJson<unknown>('POST', `${PATH}/continue`, request, 60_000),
}
