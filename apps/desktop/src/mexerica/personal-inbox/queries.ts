import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { INBOX_SOURCE_NAMES } from '../../../shared/mexerica/personal-inbox'
import { accountScoped } from '../../app/accountStorage'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { replySentText, signInProblem } from './copy'
import { settleDraft } from './reply-draft'
import { applyMark } from './view'

import type {
  InboxItem,
  InboxMark,
  InboxReplyRequest,
  InboxSignInAgain,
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
      // New activity in the thread keeps what is on screen while it is read again.
      placeholderData: (previous) => previous,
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

/** Sends the draft of an item as one operation, recorded before it leaves. */
export function useSendReply(teamId: string, item: InboxItem) {
  return useMutation(
    {
      mutationFn: async ({ operationId, text, shared }: Omit<InboxReplyRequest, 'key'>) => {
        const outcome = await window.api
          .mexericaPersonalInboxReply(teamId, item.accountId, {
            operationId,
            key: item.key,
            text,
            shared,
          })
          .catch(() => ({ error: 'no_answer' }))

        settleDraft(item.key, operationId, outcome)

        return outcome
      },
      onSuccess: (outcome) => {
        if ('state' in outcome && outcome.state === 'sent') {
          toast.success(replySentText(item.source))
        }
      },
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** Asks whether a reply with no answer arrived. */
export function useCheckReply(teamId: string, item: InboxItem) {
  return useMutation(
    {
      mutationFn: async (operationId: string) => {
        const outcome = await window.api
          .mexericaPersonalInboxCheckReply(teamId, operationId)
          .catch(() => ({ error: 'no_answer' }))

        settleDraft(item.key, operationId, outcome, true)
        if ('state' in outcome && outcome.state === 'sent') {
          toast.success(replySentText(item.source))
        }

        return outcome
      },
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** The person says whether an unconfirmed reply is at the source. */
export function useResolveReply(teamId: string, item: InboxItem) {
  return useMutation(
    {
      mutationFn: async ({ operationId, sent }: { operationId: string; sent: boolean }) => {
        const outcome = await window.api
          .mexericaPersonalInboxResolveReply(teamId, operationId, sent)
          .catch(() => ({ error: 'no_answer' }))

        settleDraft(item.key, operationId, outcome, true)

        return outcome
      },
      onSettled: () => refresh(teamId),
    },
    queryClient,
  )
}

/** A server that does not take replies also refuses to be told which account signs in again. */
const takesReplies = (teamId: string, source: InboxSource) =>
  queryClient
    .getQueryData<PersonalInbox | null>(inboxKey(teamId))
    ?.sources.find((each) => each.source === source)?.canReply === true

/** Opens the source's sign-in in the system browser. */
export function useStartInbox(teamId: string) {
  return useMutation(
    {
      mutationFn: ({ source, ...again }: InboxSignInAgain & { source: InboxSource }) =>
        window.api.mexericaPersonalInboxStart(
          teamId,
          source,
          takesReplies(teamId, source) ? again : {},
        ),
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
