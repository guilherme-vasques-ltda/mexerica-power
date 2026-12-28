import { useQuery } from '@tanstack/react-query'

import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { mcpServersQuery } from '../../lib/query/mcp-servers'
import { levelLabel } from '../connection-policy-labels'
import { useConnectionPolicies } from '../use-connection-policies'

import { mintlifyProblem } from './copy'

/** In a Bot's access: why a Mintlify server is not in the list, or that it waits for permission. */
export function MintlifyBotNotice({ teamId, botId }: { teamId: string; botId: string }) {
  const admin = useTeamRole(teamId) === 'ADMINISTRATOR'
  const servers = useQuery({ ...mcpServersQuery(teamId), enabled: admin }, queryClient).data
  const policies = useConnectionPolicies(teamId, botId, admin)
  const notices = [
    ...(servers ?? []).flatMap(({ id, name, mintlifySearch }) => {
      const text = mintlifyProblem(mintlifySearch)

      return text ? [{ id, name, text }] : []
    }),
    ...(policies?.connections ?? [])
      .filter(({ service, policy }) => service === 'mintlify_search' && policy.mode === 'unset')
      .map(({ connection, name }) => ({
        id: connection,
        name,
        text: t('Choose “{level}” below so this Bot can search with it.', {
          level: levelLabel('read'),
        }),
      })),
  ]

  return notices.map(({ id, name, text }) => (
    <p key={id} role="status" className="px-3 py-1 text-xs text-secondary">
      <span className="font-medium text-main">{name}</span>: {text}
    </p>
  ))
}
