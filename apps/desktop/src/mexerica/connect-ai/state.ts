import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { queryClient } from '../../lib/query/client'

import type { CardId } from './connectAiDraft'
import type { ConnectAiLink } from './links'

const linksKey = (userId: string | undefined) => ['user', userId, 'connect-ai-links'] as const

export function connectAiLinksQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: linksKey(userId),
    queryFn: () => window.api.mexericaConnectAiLinks(),
    staleTime: Infinity,
    enabled: Boolean(userId),
  })
}

/** The cards connected on this computer whose runtime still exists here. */
export function useConnectAiLinks(): ConnectAiLink[] {
  const instances = useLocalRuntimeState()?.instances
  const { data: links = [] } = useLegacyAiLinks()

  return links.filter((link) => instances?.some((item) => item.instanceId === link.instanceId))
}

export function useLegacyAiLinks(enabled = true) {
  const user = useCurrentUser()

  return useQuery(
    { ...connectAiLinksQuery(user?.id), enabled: enabled && Boolean(user?.id) },
    queryClient,
  )
}

export function setConnectAiLinks(userId: string | undefined, links: ConnectAiLink[]) {
  queryClient.setQueryData(linksKey(userId), links)
}

/** The card a runtime stands for, when it is one: it shows the card's logo and name instead. */
export function useConnectAiCard(runtimeId: string | null | undefined): CardId | undefined {
  const user = useCurrentUser()
  const links = useQuery(connectAiLinksQuery(user?.id), queryClient).data

  return runtimeId ? links?.find((link) => link.runtimeId === runtimeId)?.card : undefined
}
