import { queryOptions, useQuery } from '@tanstack/react-query'

import { connectedAppsOffered } from '../../../shared/mexerica/connected-apps'
import { queryClient } from '../../lib/query/client'

export const connectedAppsQuery = (userId: string) =>
  queryOptions({
    queryKey: ['mexerica-connected-apps', userId] as const,
    queryFn: () => window.api.mexericaConnectedApps(),
    enabled: Boolean(userId),
    retry: false,
  })

/** Whether Settings has the section: an older server, or one without the feature, says no. */
export function useConnectedAppsOffered(userId: string): boolean {
  return connectedAppsOffered(useQuery(connectedAppsQuery(userId), queryClient).data)
}
