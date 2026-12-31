import { AtlasHttpError, callJson } from '../agent/http.ts'

import type { QuickQuestionRequest } from '../../shared/mexerica/quick-question.ts'
import type { IpcMainInvokeEvent } from 'electron'

const PATH = '/mexerica-quick-question'
/** A search, two page reads and the AI: longer than the server gives all of them. */
const ASK_TIMEOUT_MS = 180_000

const requests = new Map<number, { id: string; controller: AbortController }>()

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
    const owner = event.sender.id

    requests.get(owner)?.controller.abort()
    const controller = new AbortController()
    const current = { id: request.id, controller }

    requests.set(owner, current)
    const destroyed = () => controller.abort()

    event.sender.once('destroyed', destroyed)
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
      event.sender.removeListener('destroyed', destroyed)
      if (requests.get(owner) === current) requests.delete(owner)
    }
  },
  'mexerica:cancelQuickQuestion': (event: IpcMainInvokeEvent, id: string) => {
    const current = requests.get(event.sender.id)

    if (current?.id === id) current.controller.abort()
  },
}
