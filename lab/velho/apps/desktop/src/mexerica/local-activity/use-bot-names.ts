import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices'
import { nearestBot } from '../../lib/nearestBot'

/** The Bot each of this team's conversations belongs to, by its name; unknown elsewhere. */
export function useBotNames(teamId: string | undefined): (sessionId: string) => string | null {
  const { data } = useQuery({ ...agentSessionsQuery(teamId ?? ''), enabled: Boolean(teamId) })
  const picks = useAgentAvatarPicks()

  return useMemo(() => {
    const byId = new Map((data ?? []).map((row) => [row.sessionId, row]))

    return (sessionId) =>
      nearestBot(
        sessionId,
        (id) => byId.get(id),
        (row) => isBotRow(row, picks.get(row.sessionId)),
        (row) => row.parentSessionId,
      )?.title ?? null
  }, [data, picks])
}
