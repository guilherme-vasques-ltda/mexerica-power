import { AtlasHttpError, callJson, teamQuery } from '../agent/http'

import type {
  GroupSubject,
  GroupSubjectScope,
  GroupSubjects,
  SubjectMessages,
  SubjectScope,
} from '../../shared/mexerica/group-subjects'

const subjects = ({ channelId }: GroupSubjectScope) =>
  `/agent/conversations/${encodeURIComponent(channelId)}/group-subjects`
const messages = (scope: SubjectScope) =>
  `${subjects(scope)}/${encodeURIComponent(scope.subjectId)}/messages`

async function listGroupSubjects(scope: GroupSubjectScope) {
  try {
    return await callJson<GroupSubjects>('GET', subjects(scope) + teamQuery(scope.teamId))
  } catch (error) {
    // Both an unavailable group and a server with no support should hide the entry point.
    if (error instanceof AtlasHttpError && error.status === 404) return null
    throw error
  }
}

export const groupSubjectsChannels = {
  'agent:listGroupSubjects': (_event: unknown, scope: GroupSubjectScope) =>
    listGroupSubjects(scope),
  'agent:createGroupSubject': (_event: unknown, scope: GroupSubjectScope, subject: GroupSubject) =>
    callJson<GroupSubject>('POST', subjects(scope) + teamQuery(scope.teamId), subject),
  'agent:listSubjectMessages': (_event: unknown, scope: SubjectScope, before?: string) =>
    callJson<SubjectMessages>(
      'GET',
      messages(scope) +
        teamQuery(scope.teamId) +
        (before ? `&before=${encodeURIComponent(before)}` : ''),
    ),
  'agent:addSubjectMessage': (
    _event: unknown,
    scope: SubjectScope,
    message: { id: string; text: string },
  ) => callJson('POST', messages(scope) + teamQuery(scope.teamId), message),
}
