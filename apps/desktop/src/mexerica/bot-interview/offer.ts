import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

const offer = (teamId: string) => ({
  queryKey: [...queryKeys.team(teamId), 'bot-interview-offer'],
  queryFn: () => window.api.mexericaBotInterviewOffered(),
  retry: false,
})

/** Whether this server interviews Bots; with an older one nothing shows. */
export const useBotInterviewOffered = (teamId: string) =>
  useQuery(offer(teamId), queryClient).data === true

export const botInterviewOffered = (teamId: string) =>
  queryClient.fetchQuery(offer(teamId)).catch(() => false)
