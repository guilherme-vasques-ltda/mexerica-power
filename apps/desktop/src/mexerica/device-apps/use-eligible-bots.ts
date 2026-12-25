import { useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { useBergaChatId } from '../berga/queries'

import { pickerBots } from './picker'

/** The Bots the person may give access to: their own in this team, and their Berga. */
export function useEligibleBots(teamId: string, userId: string, enabled: boolean) {
  const sessions = agentSessionsQuery(teamId)
  const query = useQuery(
    { ...sessions, queryKey: [...sessions.queryKey, 'device-apps', userId], enabled },
    queryClient,
  )
  const berga = useBergaChatId(enabled ? teamId : undefined)
  const own = (query.isSuccess ? query.data : []).filter(
    (row) =>
      isBotRow(row) &&
      (!row.teamId || row.teamId === teamId) &&
      row.isOwner === true &&
      !row.group &&
      row.kind !== 'channel',
  )

  return { query, bots: pickerBots(own, berga) }
}
