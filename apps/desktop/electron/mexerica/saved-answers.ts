import {
  parseKeepableQuestion,
  parseSavedAnswer,
  parseSavedAnswerList,
  savedAnswersPath,
} from '../../shared/mexerica/saved-answers.ts'
import { AtlasHttpError, callJson } from '../agent/http.ts'

import type { SavedAnswerChange, SavedAnswerWhere } from '../../shared/mexerica/saved-answers.ts'

const TIMEOUT_MS = 10_000

type Send = typeof callJson<unknown>

const read = (send: Send, teamId: string, rest: string) =>
  send('GET', savedAnswersPath(teamId, rest), undefined, TIMEOUT_MS)

const write = (send: Send, method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: object) =>
  send(method, path, body, TIMEOUT_MS)

const item = (teamId: string, id: string) => savedAnswersPath(teamId, `/${encodeURIComponent(id)}`)

/** An older server and the feature switched off both answer 404: nothing is offered. */
export async function savedAnswersOffered(teamId: string, send: Send = callJson) {
  try {
    const features = (await read(send, teamId, '/capabilities')) as { savedAnswers?: unknown }

    return features?.savedAnswers === 1
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404) return false
    throw error
  }
}

export const listSavedAnswers = async (teamId: string, send: Send = callJson) =>
  parseSavedAnswerList(await read(send, teamId, ''))

export const keepableQuestion = async (teamId: string, requestId: string, send: Send = callJson) =>
  parseKeepableQuestion(await read(send, teamId, `/question/${encodeURIComponent(requestId)}`))

export const keepAnswer = async (
  teamId: string,
  requestId: string,
  where: SavedAnswerWhere,
  send: Send = callJson,
) => parseSavedAnswer(await write(send, 'POST', savedAnswersPath(teamId), { requestId, ...where }))

export const changeSavedAnswer = async (
  teamId: string,
  id: string,
  change: SavedAnswerChange,
  send: Send = callJson,
) => parseSavedAnswer(await write(send, 'PATCH', item(teamId, id), change))

export const deleteSavedAnswer = async (teamId: string, id: string, send: Send = callJson) => {
  await write(send, 'DELETE', item(teamId, id))
}

export const savedAnswerChannels = {
  'mexerica:savedAnswersOffered': (_event: unknown, teamId: string) => savedAnswersOffered(teamId),
  'mexerica:savedAnswers': (_event: unknown, teamId: string) => listSavedAnswers(teamId),
  'mexerica:keepableQuestion': (_event: unknown, teamId: string, requestId: string) =>
    keepableQuestion(teamId, requestId),
  'mexerica:keepAnswer': (
    _event: unknown,
    teamId: string,
    requestId: string,
    where: SavedAnswerWhere,
  ) => keepAnswer(teamId, requestId, where),
  'mexerica:changeSavedAnswer': (
    _event: unknown,
    teamId: string,
    id: string,
    change: SavedAnswerChange,
  ) => changeSavedAnswer(teamId, id, change),
  'mexerica:deleteSavedAnswer': (_event: unknown, teamId: string, id: string) =>
    deleteSavedAnswer(teamId, id),
}
