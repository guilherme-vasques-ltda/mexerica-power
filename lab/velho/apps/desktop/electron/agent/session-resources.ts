import { callJson, teamQuery } from './http'

import type {
  SessionResource,
  SessionResourcesResponse,
} from '../../src/api/session-resource-types'

export function getSessionResources(
  sessionId: string,
  teamId: string,
): Promise<SessionResourcesResponse> {
  return callJson(
    'GET',
    `/agent/conversations/${encodeURIComponent(sessionId)}/resources${teamQuery(teamId)}`,
    undefined,
    12_000,
  )
}

export function unlinkSessionResource(
  sessionId: string,
  teamId: string,
  resourceId: string,
): Promise<{ ok: boolean }> {
  return callJson(
    'DELETE',
    `/agent/conversations/${encodeURIComponent(sessionId)}/resources/${encodeURIComponent(resourceId)}${teamQuery(teamId)}`,
    undefined,
    12_000,
  )
}

export function setSessionResourceWatch(
  sessionId: string,
  teamId: string,
  resourceId: string,
  enabled: boolean,
): Promise<{ resource: SessionResource }> {
  return callJson(
    'PATCH',
    `/agent/conversations/${encodeURIComponent(sessionId)}/resources/${encodeURIComponent(resourceId)}/watch${teamQuery(teamId)}`,
    { enabled },
    12_000,
  )
}
