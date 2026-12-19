import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { isBotRow } from '../../lib/agentAvatarChoices'

import type { OwnBot } from './types'

/** The person's own Bots in the team, the ones an account can be allowed to. */
export function useOwnBots(teamId: string): OwnBot[] {
  const rows = useAgentSessions(teamId).data ?? []

  return rows.filter((row) => row.isOwner && isBotRow(row))
}
