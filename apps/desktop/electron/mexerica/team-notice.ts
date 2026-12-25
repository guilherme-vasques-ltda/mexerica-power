import { parseTeamNotice, teamNoticePath } from '../../shared/mexerica/team-notice.ts'
import { call } from '../atlas/client.ts'

import type { TeamNoticeDraft } from '../../shared/mexerica/team-notice.ts'

type Send = typeof call<unknown>

export const readTeamNotice = async (teamId: string, send: Send = call) =>
  parseTeamNotice(await send('GET', teamNoticePath(teamId)))

export const publishTeamNotice = async (
  teamId: string,
  { text, until, seen }: TeamNoticeDraft,
  send: Send = call,
) =>
  parseTeamNotice(
    await send('PUT', teamNoticePath(teamId), { text, until, seen }, { retry: false }),
  )

export const removeTeamNotice = async (teamId: string, seen: string, send: Send = call) =>
  parseTeamNotice(
    await send('DELETE', `${teamNoticePath(teamId)}?seen=${encodeURIComponent(seen)}`, undefined, {
      retry: false,
    }),
  )

export const teamNoticeChannels = {
  'mexerica:teamNotice': (_event: unknown, teamId: string) => readTeamNotice(teamId),
  'mexerica:publishTeamNotice': (_event: unknown, teamId: string, draft: TeamNoticeDraft) =>
    publishTeamNotice(teamId, draft),
  'mexerica:removeTeamNotice': (_event: unknown, teamId: string, seen: string) =>
    removeTeamNotice(teamId, seen),
}
