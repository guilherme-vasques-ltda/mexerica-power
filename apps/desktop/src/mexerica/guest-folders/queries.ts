import { useMutation, useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

/** Whether this team's server has guest folders: an older one, or the switch off, says no. */
export function useGuestFoldersOffered(teamId: string, enabled: boolean) {
  const offered = useQuery(
    {
      queryKey: [...queryKeys.guestFolders(teamId), 'offered'],
      queryFn: () => window.api.mexericaGuestFoldersOffered(teamId),
      enabled:
        enabled && Boolean(teamId) && typeof window.api?.mexericaGuestFoldersOffered === 'function',
      staleTime: 300_000,
    },
    queryClient,
  )

  return offered.data === true
}

/** Read again every 30 seconds while the dialog is open: guests enter and write meanwhile. */
export function useGuestFolder(teamId: string, sessionId: string) {
  return useQuery(
    {
      queryKey: queryKeys.guestFolder(teamId, sessionId),
      queryFn: () => window.api.mexericaGuestFolder(teamId, sessionId),
      refetchInterval: 30_000,
      staleTime: 0,
    },
    queryClient,
  )
}

/** Every write reads the guests again, whether or not it went through. */
export function useGuestWrite<I, O>(
  teamId: string,
  sessionId: string,
  write: (input: I) => Promise<O>,
) {
  return useMutation(
    {
      mutationFn: write,
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: queryKeys.guestFolder(teamId, sessionId) }),
    },
    queryClient,
  )
}
