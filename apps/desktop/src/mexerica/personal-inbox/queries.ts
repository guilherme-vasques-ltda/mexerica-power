import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { INBOX_SOURCE_NAMES } from '../../../shared/mexerica/personal-inbox'
import { accountScoped } from '../../app/accountStorage'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { signInProblem } from './copy'
import { applyMark } from './view'

import type {
  InboxItem,
  InboxMark,
  InboxSource,
  PersonalInbox,
} from '../../../shared/mexerica/personal-inbox'

const POLL_MS = 60_000

export const inboxKey = (teamId: string) =>
  [...queryKeys.team(teamId), accountScoped('personal-inbox')] as const

const inboxQuery = (teamId: string) =>
  queryOptions({
    queryKey: inboxKey(teamId),
    queryFn: () => window.api.mexericaPersonalInboxList?.(teamId) ?? Promise.resolve(null),
  })

const refresh = (teamId: string) => queryClient.invalidateQueries({ queryKey: inboxKey(teamId) })

/** The person's Slack and Asana; null on a server from before them. */
export function usePersonalInbox(teamId: string) {
  return useQuery(
    {
      ...inboxQuery(teamId),
      enabled: teamId !== '',
      staleTime: POLL_MS / 2,
      refetchInterval: POLL_MS,
    },
    queryClient,
  )
}

/** One item's conversation, kept in memory only while it is open. */
export function useInboxContext(teamId: string, item: InboxItem) {
  return useQuery(
    {
      queryKey: [...inboxKey(teamId), 'context', item.accountId, item.key, item.version],
      queryFn: () => window.api.mexericaPersonalInboxContext(teamId, item.accountId, item.key),
      gcTime: 0,
    },
    queryClient,
  )
}

export function useInboxMark(teamId: string) {
  return useMutation(
    {
      mutationFn: (mark: InboxMark) => window.api.mexericaPersonalInboxMark(teamId, mark),
      onMutate: async (mark) => {
        await queryClient.cancelQueries({ queryKey: inboxKey(teamId), exact: true })
        queryClient.setQueryData<PersonalInbox | null>(
          inboxKey(teamId),
          (inbox) => inbox && applyMark(inbox, mark),
        )
      },
      onError: (err) =>
        toast.apiError(t('Could not update the item'), err, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Follows the thread of an item, or stops. */
export function useInboxFollow(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ accountId, key, following }: InboxItem) =>
        window.api.mexericaPersonalInboxFollow(teamId, accountId, key, !following),
      onError: (err) =>
        toast.apiError(t('Could not update the item'), err, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Follows the thread of a pasted link; the answer says why when it could not. */
export function useFollowLink(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ accountId, link }: { accountId: string; link: string }) =>
        window.api.mexericaPersonalInboxFollowLink(teamId, accountId, link),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Puts away the notice of an interval the person has seen. */
export function useAckGap(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ accountId, until }: { accountId: string; until: string }) =>
        window.api.mexericaPersonalInboxAckGap(teamId, accountId, until),
      onError: (err) =>
        toast.apiError(t('Could not update the item'), err, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Opens the source's sign-in in the system browser. */
export function useStartInbox(teamId: string) {
  return useMutation(
    {
      mutationFn: (source: InboxSource) => window.api.mexericaPersonalInboxStart(teamId, source),
      onError: (err) =>
        toast.apiError(t('Could not start the sign-in'), err, {
          fallback: t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )
}

export function useDisconnectInbox(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ id }: { id: string; source: InboxSource }) =>
        window.api.mexericaPersonalInboxDisconnect(teamId, id),
      onSuccess: ({ revoked }, { source }) => {
        const name = INBOX_SOURCE_NAMES[source]
        const title = t('{name} disconnected', { name })

        if (revoked) toast.success(title)
        else toast.error(title, t('{name} did not confirm. Remove Mexerica there too.', { name }))
      },
      onError: (err) => toast.apiError(t('Could not disconnect'), err),
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Says how a sign-in the browser returned from went, and reads the list again. */
export function useInboxReturn(teamId: string) {
  useEffect(
    () =>
      window.api.onPersonalInboxDeepLink?.((result) => {
        if (result.error) {
          toast.error(t('Could not connect'), signInProblem(result.error))

          return
        }
        if (result.source)
          toast.success(t('{name} connected', { name: INBOX_SOURCE_NAMES[result.source] }))
        void refresh(result.teamId ?? teamId)
      }),
    [teamId],
  )
}
