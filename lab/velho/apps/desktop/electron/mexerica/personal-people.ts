import { appWindow } from './app-window.ts'
import { areaRequest } from './personal-areas.ts'

import type { PeopleRequest, PeopleScope } from '../../../../packages/personal-areas/src/people.ts'
import type { AreaReply } from './personal-areas.ts'
import type { IpcMainInvokeEvent } from 'electron'

export function personalPeople(scope: PeopleScope, request: PeopleRequest): Promise<AreaReply> {
  switch (request?.kind) {
    case 'capability':
    case 'snapshot':
      return areaRequest('personal-people', scope, request.kind)
    case 'apply':
      return areaRequest('personal-people', scope, 'apply', request.operation)
    default:
      return Promise.resolve({ ok: false, status: 404 })
  }
}

export const personalPeopleChannels = {
  'mexerica:personalPeople': (
    event: IpcMainInvokeEvent,
    scope: PeopleScope,
    request: PeopleRequest,
  ): Promise<AreaReply> =>
    appWindow(event) ? personalPeople(scope, request) : Promise.resolve({ ok: false, status: 401 }),
}
