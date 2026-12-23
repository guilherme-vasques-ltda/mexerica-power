import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryKeys } from '../../lib/query/keys'

/** Whether this server lets teammates bring public Bots into their chats; no until it says so. */
export function usePublicBots(): boolean {
  const userId = useCurrentUser()?.id

  return (
    useQuery({
      queryKey: queryKeys.publicBots(userId),
      queryFn: () => window.api.mexericaPublicBotsAvailable(),
      staleTime: 60_000,
    }).data === true
  )
}
