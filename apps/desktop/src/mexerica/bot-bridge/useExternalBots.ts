// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import {
  bridgeProviders,
  isAgentProvider,
  isBridgeId,
  isBridgeProvider,
} from '../../../shared/mexerica/bot-bridge'
import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { withDelivery } from './connectionState'
import { duringCapyConnectionChange } from './personal-capy-session'

import type { BridgeLink, BridgeOp } from '../../../shared/mexerica/bot-bridge'

const key = (team: string, user: string) =>
  [...queryKeys.team(team), 'external-bots', user] as const

export {
  chooseExternalDestination,
  externalMention,
  externalMentionId,
} from '../../../shared/mexerica/bot-bridge'

export async function bridgeCall<T>(teamId: string, op: BridgeOp): Promise<T> {
  const invoke = window.api?.mexericaBotBridge

  if (!invoke) throw new Error('External Bots unavailable')

  const call = () => invoke(teamId, op) as Promise<T>

  if ((op.kind === 'agent-connect' || op.kind === 'agent-disconnect') && op.provider === 'capy')
    return duringCapyConnectionChange(call)

  return call()
}

export function decodeLinks(value: unknown): BridgeLink[] {
  if (!Array.isArray(value)) throw new Error('Invalid external Bots response')

  return value.filter((item): item is BridgeLink =>
    Boolean(
      item &&
      isBridgeId(item.id) &&
      typeof item.name === 'string' &&
      typeof item.account === 'string' &&
      (item.providerId === undefined
        ? item.provider === bridgeProviders.grok.label
        : isBridgeProvider(item.providerId) || isAgentProvider(item.providerId)) &&
      item.activation === 'manual' &&
      Array.isArray(item.conversations) &&
      item.conversations.every(
        (c: { channel?: unknown; kind?: unknown }) =>
          c && isBridgeId(c.channel) && (c.kind === 'direct' || c.kind === 'room'),
      ),
    ),
  )
}

export function useExternalBots(teamId: string) {
  const user = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      queryKey: key(teamId, user),
      queryFn: async () => decodeLinks(await bridgeCall(teamId, { kind: 'list' })),
      enabled: Boolean(teamId && user && window.api?.mexericaBotBridge),
      gcTime: 0,
      retry: false,
      staleTime: 10_000,
      refetchInterval: (query) => (query.state.data?.length ? 10_000 : false),
      refetchIntervalInBackground: false,
    },
    queryClient,
  )
  const { delivery, requestReceipts } = useExternalCapabilities(teamId)
  const links = useMemo(
    () => (query.isSuccess ? withDelivery(query.data ?? [], delivery) : []),
    [query.isSuccess, query.data, delivery],
  )

  return {
    available: query.isSuccess,
    requestReceipts: requestReceipts === 1,
    links,
    refresh: () => queryClient.invalidateQueries({ queryKey: key(teamId, user) }),
  }
}

/** What this server offers; an older one answers nothing useful and offers only Grok. */
export function useExternalCapabilities(teamId: string) {
  const user = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      queryKey: [...key(teamId, user), 'capabilities'],
      queryFn: async () =>
        readCapabilities(await bridgeCall(teamId, { kind: 'capabilities' }).catch(() => null)),
      enabled: Boolean(teamId && user && window.api?.mexericaBotBridge),
      retry: false,
      staleTime: 300_000,
    },
    queryClient,
  )

  // Wait for the offer before showing a provider. The query handles older servers.
  return query.data ?? readCapabilities({ providers: [] })
}
