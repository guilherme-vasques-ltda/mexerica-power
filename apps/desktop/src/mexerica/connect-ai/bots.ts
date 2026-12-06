import { useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'

/** The Bots of this team that run on a runtime, by title: they change AI with it. */
export function useBotsOn(teamId: string | undefined, runtimeId: string | undefined): string[] {
  const rows = useQuery(
    { ...agentSessionsQuery(teamId ?? ''), enabled: Boolean(teamId) },
    queryClient,
  ).data

  return runtimeId
    ? (rows ?? [])
        .filter((row) => isBotRow(row) && row.runtimeId === runtimeId)
        .map((row) => row.title)
    : []
}
