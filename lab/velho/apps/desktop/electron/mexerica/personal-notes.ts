import { meetingSummary } from '../main/local-runtime/index.ts'

import { appWindow } from './app-window.ts'
import { areaRequest } from './personal-areas.ts'

import type { NotesRequest, NotesScope } from '../../../../packages/personal-areas/src/notes.ts'
import type { AreaReply } from './personal-areas.ts'
import type { IpcMainInvokeEvent } from 'electron'

const noteId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

/** The server has no AI of this person's that can answer now; one connected here may. */
const ELSEWHERE = new Set<unknown>([
  'meeting_summary_no_model',
  'meeting_summary_offline',
  'meeting_summary_sign_in',
])

async function summarize(
  scope: NotesScope,
  transcript: string,
  locale: string,
): Promise<AreaReply> {
  // A little longer than the server gives itself.
  const reply = await areaRequest(
    'personal-notes',
    scope,
    'meeting-summary',
    { transcript, locale },
    95_000,
  )

  if (reply.ok || !ELSEWHERE.has(reply.code)) return reply
  const summary = await meetingSummary(scope.userId, transcript, locale)

  if (summary === 'none') return reply

  return summary
    ? { ok: true, value: { summary } }
    : { ok: false, status: 502, code: 'meeting_summary_failed' }
}

export function personalNotes(scope: NotesScope, request: NotesRequest): Promise<AreaReply> {
  const refuse = Promise.resolve<AreaReply>({ ok: false, status: 404 })

  switch (request?.kind) {
    case 'capability':
      return areaRequest('personal-notes', scope, 'capability')
    case 'list':
      return areaRequest('personal-notes', scope, 'notes')
    case 'read':
      return typeof request.id === 'string' && noteId.test(request.id)
        ? areaRequest('personal-notes', scope, `notes/${request.id}`)
        : refuse
    case 'search':
      return typeof request.query === 'string'
        ? areaRequest('personal-notes', scope, 'search', { query: request.query })
        : refuse
    case 'apply':
      return areaRequest('personal-notes', scope, 'apply', request.operation)
    case 'summary-computer':
      return areaRequest('personal-notes', scope, 'meeting-summary')
    case 'summarize':
      return typeof request.transcript === 'string' && typeof request.locale === 'string'
        ? summarize(scope, request.transcript, request.locale)
        : refuse
    default:
      return refuse
  }
}

export const personalNotesChannels = {
  'mexerica:personalNotes': (
    event: IpcMainInvokeEvent,
    scope: NotesScope,
    request: NotesRequest,
  ): Promise<AreaReply> =>
    appWindow(event) ? personalNotes(scope, request) : Promise.resolve({ ok: false, status: 401 }),
}
