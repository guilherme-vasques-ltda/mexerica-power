import { appWindow } from './app-window.ts'
import { areaRequest } from './personal-areas.ts'

import type { NotesRequest, NotesScope } from '../../../../packages/personal-areas/src/notes.ts'
import type { AreaReply } from './personal-areas.ts'
import type { IpcMainInvokeEvent } from 'electron'

const noteId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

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
