import { useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../../components/sidebar/agentSessions'
import { isBotRow } from '../../../lib/agentAvatarChoices'
import { queryClient } from '../../../lib/query/client'

/** The person's own Bots in this team, to pick some of them. */
export function useOwnBots(teamId: string, enabled: boolean) {
  const rows = useQuery({ ...agentSessionsQuery(teamId), enabled }, queryClient).data

  return (rows ?? []).filter(
    (row) => isBotRow(row) && row.isOwner !== false && !row.group && row.kind !== 'channel',
  )
}
