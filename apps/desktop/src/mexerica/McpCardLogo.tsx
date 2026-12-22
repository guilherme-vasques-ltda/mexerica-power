import { useQuery } from '@tanstack/react-query'

import { officialMcpAt } from '../../shared/mexerica/official-mcp-hosts'
import { queryClient } from '../lib/query/client'

import { McpIcon } from './McpIconField'
import { OfficialMcpLogo } from './official-mcp/logos/OfficialMcpLogo'

type Card = { rows: { principal: string }[]; icon?: string }

/**
 * A custom MCP connection's logo: the icon the team picked, the official connector's when the
 * address is one, the icon of the server's own site, or the plug.
 */
export function McpCardLogo({ card }: { card: Card }) {
  const address = card.rows[0]?.principal ?? ''
  const picked = card.icon
  const official = picked ? null : officialMcpAt(address)
  const { data } = useQuery(
    {
      queryKey: ['mcp-site-icon', address],
      queryFn: () => window.api.mexericaMcpSiteIcon(address),
      enabled: !picked && !official,
      staleTime: Infinity,
      retry: false,
    },
    queryClient,
  )

  return official ? <OfficialMcpLogo id={official} /> : <McpIcon image={picked ?? data} size={20} />
}
