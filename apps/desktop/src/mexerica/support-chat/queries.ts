import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { draftKey, dropDraft } from './draft'

import type {
  SupportDraft,
  SupportTicket,
  SupportTicketRow,
} from '../../../shared/mexerica/support-chat'

const MINUTE = 60_000
const scope = (userId: string) => ['mexerica', 'support-chat', userId]
const listKey = (userId: string) => [...scope(userId), 'list']
const ticketKey = (userId: string, id: string) => [...scope(userId), 'ticket', id]

export function useSupportChatReady(userId: string) {
  return (
    useQuery(
      {
        queryKey: [...scope(userId), 'ready'],
        queryFn: () => window.api.mexericaSupportChatReady(),
        staleTime: 5 * MINUTE,
      },
      queryClient,
    ).data === true
  )
}

export function useSupportTickets(userId: string, enabled: boolean) {
  return useQuery(
    {
      queryKey: listKey(userId),
      queryFn: () => window.api.mexericaSupportTickets(),
      enabled,
      refetchInterval: MINUTE,
    },
    queryClient,
  )
}

/** One conversation, asked again every 15 seconds while it is on screen. */
export function useSupportTicket(userId: string, id: string) {
  return useQuery(
    {
      queryKey: ticketKey(userId, id),
      queryFn: () => window.api.mexericaSupportTicket(id),
      refetchInterval: 15_000,
    },
    queryClient,
  )
}

/** Sends a message: into conversation `id`, or opening a new one without it. */
export function useSendSupport(userId: string, id: string | null) {
  return useMutation(
    {
      mutationFn: (draft: SupportDraft) =>
        id
          ? window.api.mexericaSupportTicketWrite(id, draft)
          : window.api.mexericaSupportTicketOpen(draft),
      // Here and not at the call, so both still run when the person left the page meanwhile.
      onError: (error) =>
        toast.apiError(t('Your message was not sent. Try again.|support chat'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      onSuccess: (ticket: SupportTicket, draft) => {
        dropDraft(draftKey(userId, id), draft.clientId)
        queryClient.setQueryData(ticketKey(userId, ticket.id), ticket)
        void queryClient.invalidateQueries({ queryKey: listKey(userId) })
      },
    },
    queryClient,
  )
}

/** The person opened the answer. A failure only leaves the mark, so nothing is said about it. */
export async function markSupportSeen(userId: string, id: string) {
  await window.api.mexericaSupportTicketSeen(id).catch(() => {})
  queryClient.setQueryData<SupportTicketRow[]>(listKey(userId), (rows) =>
    rows?.map((row) => (row.id === id ? { ...row, unread: false } : row)),
  )
}
