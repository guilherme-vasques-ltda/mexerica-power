import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { nextCapyPage, previousCapyPage } from './personal-capy-session'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { useSharedTaskScope } from '../shared-tasks/useSharedTasks'

export type Scope = NonNullable<ReturnType<typeof useSharedTaskScope>> & {
  connectionVersion: number
}
type Operation = Extract<
  BridgeOp,
  { kind: `capy-${string}` | 'capabilities' | 'agent-connect' | 'agent-disconnect' }
>
type ReadOp = Exclude<Operation, { kind: 'capy-send' | 'agent-connect' | 'agent-disconnect' }>
export type Status = 'working' | 'waiting' | 'idle' | 'failed' | 'archived' | 'done'
export type Front = { id: string; title: string; status: Status }
export type Captain = {
  id: string
  name: string
  description: string
  status: Status
  projectId: string | null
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
export type History = {
  captain: Captain
  items: { id: string; source: 'user' | 'assistant'; text: string }[]
  cursor: string | null
  beforeCursor: string | null
}

export const root = (scope: Scope | null) =>
  [
    ...queryKeys.team(scope?.teamId ?? ''),
    'personal-capy',
    scope?.userId,
    scope?.epoch,
    scope?.connectionVersion,
  ] as const

export async function call<T>(scope: Scope, op: Operation): Promise<T> {
  const invoke = window.api.mexericaBotBridge

  if (!invoke) throw new Error('Bridge unavailable')

  return (await invoke(scope.teamId, op, {
    userId: scope.userId,
    epoch: scope.epoch,
  })) as T
}

export function useCapy<T>(scope: Scope | null, op: ReadOp, poll = true, enabled = true) {
  return useQuery<T>(
    {
      queryKey: [...root(scope), op],
      queryFn: () => call<T>(scope!, op),
      enabled: Boolean(enabled && scope && window.api?.mexericaBotBridge),
      retry: false,
      networkMode: 'always',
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

export function useCapyPages() {
  const [pages, setPages] = useState<(string | undefined)[]>([undefined])

  return {
    cursor: pages.at(-1),
    canBack: pages.length > 1,
    back: () => setPages(previousCapyPage),
    canNext: (cursor: string) => !pages.includes(cursor),
    next: (cursor: string) => setPages((current) => nextCapyPage(current, cursor)),
  }
}
