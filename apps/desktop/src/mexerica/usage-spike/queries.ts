import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryKeys } from '../../lib/query/keys'

/** The server compares at most this often too. */
const POLL_MS = 10 * 60_000

/** The person's switch and today's notice; no data on a server without it. */
export function useUsageSpike(teamId: string) {
  const userId = useCurrentUser()?.id

  return useQuery({
    queryKey: queryKeys.usageSpike(teamId, userId),
    queryFn: () =>
      window.api.mexericaReadUsageSpike(teamId, Intl.DateTimeFormat().resolvedOptions().timeZone),
    enabled: userId !== undefined && typeof window.api?.mexericaReadUsageSpike === 'function',
    refetchInterval: POLL_MS,
    // The day can pass its normal while the window is hidden.
    refetchIntervalInBackground: true,
  })
}
