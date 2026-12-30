// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  ChatSummary,
  ChatSummarySource,
  ChatSummarySources,
  DirectExcerptQuestionScope,
  DirectExcerptQuestionSource,
  ExcerptAnswer,
  ExcerptQuestion,
} from '../../shared/mexerica/chat-summary.ts'
import type { WorkImagePage } from '../../shared/mexerica/work-images.ts'
import type { IpcMainInvokeEvent } from 'electron'

const PATH = '/mexerica-chat-summary'
/** Longer than the server gives the AI, so its own answer always comes first. */
const ASK_TIMEOUT_MS = 95_000

export async function chatSummaryAvailable(): Promise<boolean> {
  try {
    await callJson('GET', PATH)

    return true
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404) return false
    throw error
  }
}

const excerptRequests = new Map<number, { id: string; controller: AbortController }>()

export const chatSummaryChannels = {
  'mexerica:workImages': async (
    _event: unknown,
    teamId: string,
    sessionId: string,
    before?: string,
  ) => {
    const params = new URLSearchParams({ teamId })

    if (before) params.set('before', before)
    try {
      return await callJson<WorkImagePage>(
        'GET',
        `/agent/conversations/${encodeURIComponent(sessionId)}/work-images?${params.toString()}`,
      )
    } catch (error) {
      if (error instanceof AtlasHttpError && error.status === 404) return null
      throw error
    }
  },
  'mexerica:excerptQuestionAvailable': async (
    _event: unknown,
    scope?: DirectExcerptQuestionScope,
    source?: DirectExcerptQuestionSource,
  ) => {
    try {
      if (scope) {
        const params = new URLSearchParams(scope)

        if (source) {
          params.set('messageId', source.messageId)
          params.set('revision', String(source.revision))
        }
        const capability = await callJson<{ directExcerptQuestion?: boolean }>(
          'GET',
          `${PATH}?${params.toString()}`,
        )

        return capability.directExcerptQuestion === true
      }

      return (await callJson<{ excerptQuestion?: boolean }>('GET', PATH)).excerptQuestion === true
    } catch (error) {
      if (error instanceof AtlasHttpError) {
        if (error.status === 404 || (scope && [401, 403].includes(error.status))) return false
      }
      throw error
    }
  },
  'mexerica:askExcerpt': async (
    event: IpcMainInvokeEvent,
    id: string,
    request: ExcerptQuestion,
  ) => {
    const owner = event.sender.id

    excerptRequests.get(owner)?.controller.abort()
    const controller = new AbortController()
    const current = { id, controller }

    excerptRequests.set(owner, current)
    const destroyed = () => controller.abort()

    event.sender.once('destroyed', destroyed)
    try {
      return await callJson<ExcerptAnswer>(
        'POST',
        `${PATH}/excerpt-question`,
        request,
        55_000,
        undefined,
        controller.signal,
      )
    } finally {
      event.sender.removeListener('destroyed', destroyed)
      if (excerptRequests.get(owner) === current) excerptRequests.delete(owner)
    }
  },
  'mexerica:cancelExcerpt': (event: IpcMainInvokeEvent, id: string) => {
    const current = excerptRequests.get(event.sender.id)

    if (current?.id === id) current.controller.abort()
  },
  'mexerica:chatSummaryAvailable': () => chatSummaryAvailable(),
  'mexerica:chatSummary': (_event: unknown, teamId: string, sessionId: string, locale: string) =>
    callJson<ChatSummary>('POST', PATH, { teamId, sessionId, locale }, ASK_TIMEOUT_MS),
  'mexerica:chatSummarySources': (
    _event: unknown,
    teamId: string,
    sessionId: string,
    sources: Pick<ChatSummarySource, 'messageId' | 'revision'>[],
  ) =>
    callJson<ChatSummarySources>('POST', `${PATH}/sources`, { teamId, sessionId, sources }, 12_000),
}
