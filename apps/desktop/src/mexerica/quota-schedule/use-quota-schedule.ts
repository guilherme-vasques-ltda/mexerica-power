import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type {
  QuotaScheduleItem,
  QuotaScheduleRemoval,
  QuotaScheduleScope,
  QuotaScheduleView,
} from '../../../shared/mexerica/quota-schedule'

type Scope = QuotaScheduleScope & { newMessages: boolean }
const empty = { teamId: '', userId: '', sessionId: '' }

function quotaScheduleQuery(scope?: Scope) {
  const target = scope ?? empty

  return queryOptions({
    queryKey: queryKeys.quotaSchedules(target.teamId, target.userId, target.sessionId),
    queryFn: async () =>
      (await window.api.mexericaQuotaSchedule(target, { kind: 'list' })) as QuotaScheduleView,
    enabled: Boolean(scope && typeof window !== 'undefined' && window.api?.mexericaQuotaSchedule),
    gcTime: 0,
    refetchInterval: (query) =>
      query.state.data?.items.some(
        ({ status }) => status === 'waiting' || status === 'starting' || status === 'dispatching',
      )
        ? 5_000
        : 60_000,
  })
}

export function useQuotaSchedule(scope?: Scope) {
  const options = quotaScheduleQuery(scope)
  const view = useQuery(options, queryClient)
  const invalidate = () => queryClient.invalidateQueries({ queryKey: options.queryKey })
  const intent = useRef<{ key: string; id: string } | undefined>(undefined)
  const save = useMutation(
    {
      networkMode: 'always',
      mutationFn: async ({
        target,
        text,
        offer,
        messageId,
      }: {
        target: Scope
        text: string
        offer: string
        messageId: string
      }) =>
        (await window.api.mexericaQuotaSchedule(target, {
          kind: 'schedule',
          text,
          offer,
          messageId,
        })) as QuotaScheduleItem,
    },
    queryClient,
  )
  const cancel = useMutation(
    {
      networkMode: 'always',
      mutationFn: async (operation: QuotaScheduleRemoval) => {
        if (scope) await window.api.mexericaQuotaSchedule(scope, operation)
      },
      onError: (error) =>
        toast.apiError(t('Could not cancel'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: invalidate,
    },
    queryClient,
  )
  const offer = scope?.newMessages && !view.isError ? view.data?.offer : null

  async function submit(text: string) {
    if (!scope || !offer) return false
    const key = JSON.stringify([scope.teamId, scope.userId, scope.sessionId, text])

    if (intent.current?.key !== key) intent.current = { key, id: crypto.randomUUID() }
    try {
      const saved = await save.mutateAsync({
        target: scope,
        text,
        offer: offer.token,
        messageId: intent.current.id,
      })

      queryClient.setQueryData(options.queryKey, (previous) => ({
        offer: null,
        items: [
          saved,
          ...(previous?.items.filter((item) => item.messageId !== saved.messageId) ?? []),
        ],
      }))
      intent.current = undefined

      return saved.status !== 'cancelled'
    } catch (error) {
      // A lost reply can leave the exact message on the server. The same ID is reused on retry.
      const data = await queryClient
        .fetchQuery({ ...options, ...NOW, retry: false })
        .catch(() => undefined)

      if (
        data?.items.some(
          (item) => item.messageId === intent.current?.id && item.status !== 'cancelled',
        )
      ) {
        intent.current = undefined

        return true
      }
      toast.apiError(t('Could not schedule the message'), error, {
        fallback: t('Check your connection and try again.'),
      })

      return false
    } finally {
      void invalidate()
    }
  }

  return { offer, view, cancel, submit, saving: save.isPending }
}
