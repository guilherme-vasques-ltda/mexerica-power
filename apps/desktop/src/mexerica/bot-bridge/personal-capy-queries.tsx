import { useQuery } from '@tanstack/react-query'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { useSharedTaskScope } from '../shared-tasks/useSharedTasks'
import type { UseQueryResult } from '@tanstack/react-query'

export type Scope = NonNullable<ReturnType<typeof useSharedTaskScope>>
type Operation = Extract<BridgeOp, { kind: `capy-${string}` }>
export type Status = 'working' | 'waiting' | 'idle' | 'failed' | 'archived' | 'done'
export type Captain = {
  id: string
  name: string
  description: string
  status: Status
  selected: boolean
}
export type Catalog =
  | { connected: false }
  | {
      connected: true
      revision: string
      items: Captain[]
      chosen: Captain[]
      cursor: string | null
    }
export type Front = { id: string; title: string; status: Status }
export type History = {
  captain: Captain
  items: { id: string; source: 'user' | 'assistant'; text: string; author: string }[]
  cursor: string | null
}

export const root = (scope: Scope | null) =>
  [...queryKeys.team(scope?.teamId ?? ''), 'personal-capy', scope?.userId, scope?.epoch] as const

export async function call<T>(scope: Scope, op: Operation): Promise<T> {
  return (await window.api.mexericaBotBridge?.(scope.teamId, op, {
    userId: scope.userId,
    epoch: scope.epoch,
  })) as T
}

export function useCapy<T>(scope: Scope | null, op: Operation, poll = true) {
  return useQuery<T>(
    {
      queryKey: [...root(scope), op],
      queryFn: () => call<T>(scope!, op),
      enabled: Boolean(scope && window.api?.mexericaBotBridge),
      retry: false,
      gcTime: 0,
      staleTime: 0,
      refetchInterval: poll ? 15_000 : false,
      refetchOnWindowFocus: 'always',
      refetchOnReconnect: 'always',
    },
    queryClient,
  )
}

export const statusText = (status: Status) => {
  switch (status) {
    case 'working':
      return t('Working')
    case 'waiting':
      return t('Waiting')
    case 'idle':
      return t('Idle')
    case 'archived':
      return t('Archived')
    case 'failed':
      return t('Failed')
    case 'done':
      return t('Done')
  }
}

export function QueryState({ query }: { query: UseQueryResult<unknown> }) {
  const lost = parseAtlasError(query.error).code === 'agent_unauthorized'
  return (
    <div className="space-y-2 text-[13px] text-secondary">
      <p role="status">
        {query.isError
          ? lost
            ? t('Reconnect {name}', { name: 'Capy' })
            : t('Could not reach {service}. Try again in a moment.', { service: 'Capy' })
          : t('Loading…')}
      </p>
      {query.isError && (
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
          {t('Try again')}
        </Button>
      )}
    </div>
  )
}

export function PageActions({
  active,
  next,
  move,
}: {
  active?: string
  next: string | null
  move: (cursor?: string) => void
}) {
  return (
    <div className="flex gap-2">
      {active && (
        <Button size="sm" variant="ghost" onClick={() => move()}>
          {t('Back')}
        </Button>
      )}
      {next && next !== active && (
        <Button size="sm" variant="secondary" onClick={() => move(next)}>
          {t('Next')}
        </Button>
      )}
    </div>
  )
}
