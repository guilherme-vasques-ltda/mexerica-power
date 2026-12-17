import { ipcRenderer } from 'electron'

import type {
  NotesReply,
  NotesRequest,
  NotesScope,
} from '../../src/mexerica/personal-notes/contract'
import type {
  PeopleReply,
  PeopleRequest,
  PeopleScope,
} from '../../src/mexerica/personal-people/contract'

export const personalAreasPreloadApi = {
  mexericaPersonalPeople: (scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply> =>
    ipcRenderer.invoke('mexerica:personalPeople', scope, request),
  mexericaPersonalNotes: (scope: NotesScope, request: NotesRequest): Promise<NotesReply> =>
    ipcRenderer.invoke('mexerica:personalNotes', scope, request),
}
