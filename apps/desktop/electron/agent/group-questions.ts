// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AtlasHttpError, callJson, teamQuery } from './http.ts'

import type {
  GroupQuestion,
  GroupQuestions,
  ScheduledQuestionInput,
} from '../../shared/mexerica/group-questions'

const path = (groupId: string) =>
  '/agent/conversations/' + encodeURIComponent(groupId) + '/scheduled-questions'

export async function readGroupQuestions(teamId: string, groupId: string) {
  try {
    return await callJson<GroupQuestions>('GET', path(groupId) + teamQuery(teamId))
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404)
      return { enabled: false, questions: [] }

    throw error
  }
}

export function saveGroupQuestion(teamId: string, groupId: string, input: ScheduledQuestionInput) {
  return callJson<GroupQuestion>('POST', path(groupId) + teamQuery(teamId), input)
}

export function stopGroupQuestion(teamId: string, groupId: string, questionId: string) {
  return callJson<GroupQuestion>(
    'DELETE',
    path(groupId) + '/' + encodeURIComponent(questionId) + teamQuery(teamId),
  )
}
