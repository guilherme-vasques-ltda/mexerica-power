// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson, teamQuery } from './http'

import type { SessionConfigSelection, SessionConfigState } from '../../src/api/session-config-types'

/** `writing` also starts the chat's sleeping agent; a server that does not know it just answers. */
export function getSessionConfig(
  sessionId: string,
  teamId: string,
  writing = false,
): Promise<SessionConfigState> {
  return callJson(
    'GET',
    `/agent/conversations/${encodeURIComponent(sessionId)}/model-config${teamQuery(teamId)}${writing ? '&writing=1' : ''}`,
    undefined,
    12_000,
  )
}

export function setSessionConfig(
  sessionId: string,
  teamId: string,
  selection: SessionConfigSelection,
): Promise<SessionConfigState> {
  return callJson(
    'PATCH',
    `/agent/conversations/${encodeURIComponent(sessionId)}/model-config${teamQuery(teamId)}`,
    selection,
    35_000,
  )
}
