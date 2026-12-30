import { ipcRenderer } from 'electron'

import type { WindowGroupSubjectsApi } from '../../shared/mexerica/group-subjects'

export const groupSubjectsPreloadApi: WindowGroupSubjectsApi = {
  listGroupSubjects: (scope) => ipcRenderer.invoke('agent:listGroupSubjects', scope),
  createGroupSubject: (scope, subject) =>
    ipcRenderer.invoke('agent:createGroupSubject', scope, subject),
  listSubjectMessages: (scope, before) =>
    ipcRenderer.invoke('agent:listSubjectMessages', scope, before),
  addSubjectMessage: (scope, message) =>
    ipcRenderer.invoke('agent:addSubjectMessage', scope, message),
}
