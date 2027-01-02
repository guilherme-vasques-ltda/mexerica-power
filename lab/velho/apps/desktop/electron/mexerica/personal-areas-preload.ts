import { ipcRenderer } from 'electron'

import type {
  AreasReply,
  AreasRequest,
  AreasScope,
} from '../../../../packages/personal-areas/src/areas.ts'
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
import type { Reply, Request, TaskScope } from '../../../../packages/personal-areas/src/tasks.ts'
import type {
  TaskCompletionReply,
  TaskCompletionRequest,
} from '../../shared/mexerica/task-completion.ts'

export const personalAreasPreloadApi = {
  mexericaPersonalTasks: (scope: TaskScope, request: Request): Promise<Reply> =>
    ipcRenderer.invoke('mexerica:personalTasks', scope, request),
  mexericaPersonalPeople: (scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply> =>
    ipcRenderer.invoke('mexerica:personalPeople', scope, request),
  mexericaPersonalNotes: (scope: NotesScope, request: NotesRequest): Promise<NotesReply> =>
    ipcRenderer.invoke('mexerica:personalNotes', scope, request),
  mexericaAreas: (scope: AreasScope, request: AreasRequest): Promise<AreasReply> =>
    ipcRenderer.invoke('mexerica:areas', scope, request),
  mexericaTaskCompletion: (request: TaskCompletionRequest): Promise<TaskCompletionReply> =>
    ipcRenderer.invoke('mexerica:taskCompletion', request),
}
