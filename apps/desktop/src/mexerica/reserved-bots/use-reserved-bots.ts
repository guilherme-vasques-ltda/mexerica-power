import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { reservedText } from './texts'

const OFFER_MS = 5 * 60 * 1000
const RESERVED = 'mexerica-reserved'

const reservedKey = (teamId: string, bot: string) =>
  [...queryKeys.team(teamId), RESERVED, bot] as const

/** False until the server announces reserved Bots: an older server shows nothing of it. */
export function useReservedOffer(enabled = true) {
  const user = useCurrentUser()

  return (
    useQuery(
      {
        queryKey: ['user', user?.id, 'mexerica-reserved-offer'] as const,
        queryFn: () => window.api.mexericaReservedOffer(),
        staleTime: OFFER_MS,
        refetchInterval: OFFER_MS,
        retry: false,
        enabled: enabled && Boolean(user?.id),
      },
      queryClient,
    ).data === true
  )
}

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

const failure = (error: unknown) => {
  const code = error instanceof Error ? error.message : ''

  if (code.includes('reserved_bot_group')) return reservedText.group()
  if (code.includes('reserved_bot_folder_overlap')) return reservedText.folder()

  return reservedText.unknownFailure()
}

/** Turning on is one click; releasing is asked first by the caller, and sent with the confirmation. */
export function useReservedChange(teamId: string, bot: string) {
  return useMutation(
    {
      mutationFn: (release: boolean) => window.api.mexericaReservedSet(teamId, bot, release),
      onSuccess: ({ reserved }) => {
        queryClient.setQueryData(reservedKey(teamId, bot), reserved)
        void queryClient.invalidateQueries({ queryKey: [...queryKeys.team(teamId), RESERVED] })
      },
      onError: (error) => toast.error(reservedText.changeFailed(), failure(error)),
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

export const oincognitoLocale = () => locale
