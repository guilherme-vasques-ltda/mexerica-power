import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useServerOffer } from '../server-offer'

import { reservedText } from './texts'

const RESERVED = 'mexerica-reserved'

const reservedKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), RESERVED, bot] as const

/** False until the server announces reserved Bots: an older server shows nothing of it. */
export const useReservedOffer = (enabled = true) =>
  useServerOffer('mexerica-reserved-offer', () => window.api.mexericaReservedOffer(), enabled) ===
  true

export function useReserved(teamId: string, bot: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: reservedKey(teamId, bot),
      queryFn: () => window.api.mexericaReservedRead(teamId, bot),
      enabled,
      retry: false,
    },
    queryClient,
  )
}

/** Releasing is asked first by the caller, and sent with the confirmation. */
export function useReservedChange(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (release: boolean) => window.api.mexericaReservedSet(teamId, bot, release),
      onSuccess: ({ reserved }) => {
        queryClient.setQueryData(reservedKey(teamId, bot), reserved)
        void queryClient.invalidateQueries({ queryKey: [...queryKeys.team(teamId), RESERVED] })
      },
      onError: () => toast.error(reservedText.changeFailed(), reservedText.unknownFailure()),
    },
    queryClient,
  )
}

/** Reserved Bots that are archived: shown only when there are some. */
export function useReservedArchived(teamId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: [...queryKeys.team(teamId), RESERVED, 'archived'] as const,
      queryFn: () => window.api.mexericaReservedArchived(teamId),
      enabled,
      retry: false,
    },
    queryClient,
  )
}
