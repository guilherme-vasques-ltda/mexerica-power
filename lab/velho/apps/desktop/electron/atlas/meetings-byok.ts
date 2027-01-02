// Workspace BYOK Recall.ai account client (MEP-831).
import { call } from './client'

import type {
  SaveTeamRecallAccountInput,
  TeamRecallAccount,
  TestTeamRecallAccountInput,
} from '../../src/mexerica/meetings/recall-byok-types'

export function getTeamRecallAccount(teamId: string): Promise<TeamRecallAccount> {
  return call<TeamRecallAccount>('GET', `/teams/${teamId}/meetings/recall-account`)
}

export function setTeamRecallAccount(
  teamId: string,
  input: SaveTeamRecallAccountInput,
): Promise<TeamRecallAccount> {
  return call<TeamRecallAccount>('PUT', `/teams/${teamId}/meetings/recall-account`, input, {
    retry: false,
  })
}

export function testTeamRecallAccount(
  teamId: string,
  input?: TestTeamRecallAccountInput,
): Promise<{ ok: true }> {
  return call<{ ok: true }>('POST', `/teams/${teamId}/meetings/recall-account/test`, input, {
    retry: false,
  })
}

export async function deleteTeamRecallAccount(teamId: string): Promise<void> {
  await call('DELETE', `/teams/${teamId}/meetings/recall-account`, undefined, { retry: false })
}
