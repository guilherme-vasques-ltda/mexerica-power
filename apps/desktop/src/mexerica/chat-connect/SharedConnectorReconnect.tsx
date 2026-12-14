import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { refreshCatalog, useCatalogCapabilities } from '../composio/use-catalog'
import { useTeamConnections } from '../composio/use-team-connections'

import { sharedReconnectTargets } from './shared-reconnect'

export function SharedConnectorReconnect({ teamId, appName }: { teamId: string; appName: string }) {
  const role = useTeamRole(teamId)
  const caps = useCatalogCapabilities(teamId)
  const eligible = role === 'ADMINISTRATOR' && caps?.teamReconnect === true
  const rows = useTeamConnections(teamId, eligible)
  const targets = sharedReconnectTargets(rows ?? [], appName, role, caps)
  const [confirmed, setConfirmed] = useState(false)
  const reconnect = useMutation(
    {
      mutationFn: async (id: string) => {
        const current = targets.find((target) => target.id === id)

        if (!current) return
        const result = await window.api.atlasConnectCatalogInWindow(
          teamId,
          current.toolkit,
          current.id,
          'team',
        )

        if (
          'connection' in result &&
          result.teamId === teamId &&
          result.connection.id === current.id
        ) {
          setConfirmed(true)
          void refreshCatalog(teamId)
        } else if (!('error' in result) || result.error !== 'access_denied') {
          toast.error(t('Could not connect the service'))
        }
      },
      onError: () => toast.error(t('Could not connect the service')),
      retry: false,
    },
    queryClient,
  )

  if (!eligible) return <span>{t('Ask an administrator')}</span>
  if (confirmed) return <span role="status">{t('No member can use it yet')}</span>
  if (!targets.length) return <span>{t('Reconnect required')}</span>

  return (
    <div className="flex flex-wrap gap-2">
      {targets.map((target) => (
        <Button
          key={target.id}
          type="button"
          size="sm"
          variant="secondary"
          disabled={reconnect.isPending}
          onClick={() => reconnect.mutate(target.id)}
        >
          {`${t('Reconnect')} · ${target.displayName}`}
        </Button>
      ))}
    </div>
  )
}
