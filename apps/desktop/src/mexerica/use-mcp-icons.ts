import { useQuery } from '@tanstack/react-query'

import { toast } from '../components/ui/toast'
import { useTeamRole } from '../hooks/useTeamRole'
import { t } from '../i18n'
import { queryClient } from '../lib/query/client'
import { queryKeys } from '../lib/query/keys'

import type { McpIconChange, McpIcons } from '../../shared/mexerica/mcp-icons'

const iconsKey = (teamId: string) => [...queryKeys.team(teamId), 'mcp-connection-icons'] as const

/**
 * The icon of each custom MCP connection, by server id. Undefined while loading, null when the
 * server has no icons API: the cards then keep the plug and the editor hides the field.
 */
export function useMcpIcons(teamId: string | undefined): McpIcons | null | undefined {
  const role = useTeamRole(teamId)
  const isAdmin = role === 'ADMINISTRATOR'
  const { data } = useQuery(
    {
      queryKey: iconsKey(teamId ?? ''),
      queryFn: () => window.api.mexericaMcpIcons(teamId!),
      enabled: Boolean(teamId) && isAdmin,
      staleTime: 60_000,
    },
    queryClient,
  )

  if (role === undefined) return undefined

  return isAdmin ? data : null
}

/** Saves what the editor changed, if anything, once the server is saved, and refreshes the cards. */
export async function saveMcpIconChange(teamId: string, serverId: string, change: McpIconChange) {
  if (!change) return
  try {
    await window.api.mexericaSaveMcpIcon(teamId, serverId, change.image)
  } catch (err) {
    toast.apiError(t('The MCP server was saved, but not its icon'), err)
  }
  await queryClient.invalidateQueries({ queryKey: iconsKey(teamId) })
}
