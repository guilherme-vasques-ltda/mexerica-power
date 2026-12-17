import { ipcRenderer } from 'electron'

import type {
  NotesReply,
  NotesRequest,
  NotesScope,
} from '../../../../packages/personal-areas/src/notes.ts'
import type {
  PeopleReply,
  PeopleRequest,
  PeopleScope,
} from '../../../../packages/personal-areas/src/people.ts'

export const personalAreasPreloadApi = {
  mexericaPersonalPeople: (scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply> =>
    ipcRenderer.invoke('mexerica:personalPeople', scope, request),
  mexericaPersonalNotes: (scope: NotesScope, request: NotesRequest): Promise<NotesReply> =>
    ipcRenderer.invoke('mexerica:personalNotes', scope, request),
}
