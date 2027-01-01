import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { sidePollMs } from '../chat-relist/listPace'
import {
  decideHeldMessage,
  decisionFailure,
  heldMessagesSupported,
  readHeldMessages,
} from './client'

import type { HeldDecision, HeldMessage } from './contract'

const POLL_MS = 15_000
const NONE: HeldMessage[] = []

const supportedQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'held-messages-supported', userId] as const,
    queryFn: () => heldMessagesSupported(teamId),
    enabled: Boolean(teamId && userId),
    staleTime: 300_000,
    // Asked again now and then: a failure or an update of the server changes the answer.
    refetchInterval: (query) => (query.state.data ? false : 300_000),
    retry: false,
  })

const heldMessagesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'held-messages', userId] as const,
    queryFn: () => readHeldMessages(teamId),
    refetchInterval: ({ state }) => (state.data?.length ? POLL_MS : sidePollMs(teamId, POLL_MS)),
    // A failure is read again at the next poll; what is shown stays meanwhile.
    retry: false,
  })

/** The viewer's own held messages in this team: still waiting, and marked as read lately. */
export function useHeldMessages(teamId: string): HeldMessage[] {
  const userId = useCurrentUser()?.id ?? ''

  const supported = useQuery(supportedQuery(teamId, userId), queryClient).data === true

  return (
    useQuery({ ...heldMessagesQuery(teamId, userId), enabled: supported }, queryClient).data ?? NONE
  )
}

export function useHeldDecision(teamId: string, heldId: string) {
  const userId = useCurrentUser()?.id ?? ''

  return useMutation(
    {
      mutationFn: (decision: HeldDecision) => decideHeldMessage(teamId, heldId, decision),
      onError: (error: unknown, { action }) =>
        toast.error(
          action === 'read' ? t('Could not mark as read') : t('Could not run the message'),
          decisionFailure(error),
        ),
      // Awaited, so the buttons stay off until the list agrees.
      onSettled: () => queryClient.invalidateQueries(heldMessagesQuery(teamId, userId)),
    },
    queryClient,
  )
}
