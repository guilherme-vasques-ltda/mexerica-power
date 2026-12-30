import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { nextOccurrencesAfter } from '../../views/triggers/calendar/occurrences'
import { clearFailureNotice, keepFailureNotice } from '../failureNotice'

import type {
  AgentTrigger,
  CreateAgentTriggerInput,
  UpdateAgentTriggerInput,
} from '../../api/agent-trigger-types'

export const conversationTriggersQuery = (teamId: string, sessionId: string) =>
  queryOptions({
    queryKey: queryKeys.triggerList(teamId, 'conversation', sessionId),
    queryFn: () => api.agentListTriggers(teamId, sessionId),
    enabled: Boolean(teamId && sessionId),
    refetchInterval: 30_000,
  })

export const triggerQuery = (teamId: string, id: string) =>
  queryOptions({
    queryKey: queryKeys.trigger(teamId, id),
    queryFn: () => api.agentGetTrigger(id, teamId),
    refetchOnMount: 'always' as const,
  })

export const triggerItemsQuery = (teamId: string, id: string, userId: string) =>
  queryOptions({
    queryKey: queryKeys.triggerItems(teamId, id, userId),
    queryFn: () => api.agentTriggerItems(id, teamId),
    gcTime: 0,
    refetchOnMount: 'always' as const,
    refetchOnWindowFocus: 'always' as const,
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => item.quote?.status === 'pending') ? 5_000 : false,
  })

export const triggerQuoteQuery = (
  teamId: string,
  triggerId: string,
  userId: string,
  itemId: string,
  versionId: string,
) =>
  queryOptions({
    queryKey: queryKeys.triggerQuote(teamId, triggerId, userId, itemId, versionId),
    queryFn: () => api.agentTriggerQuote(triggerId, itemId, versionId, teamId),
    ...NOW,
    gcTime: 0,
    retry: false,
  })

export function useItemAgain(teamId: string, triggerId: string, userId: string) {
  const client = useQueryClient()
  const queryKey = queryKeys.triggerItems(teamId, triggerId, userId)

  return useMutation({
    mutationFn: ({ itemId, again }: { itemId: string; again: boolean }) =>
      api.agentTriggerItemAgain(triggerId, itemId, again, teamId),
    onSuccess: (items) => {
      if (client.getQueryState(queryKey)?.status === 'success') client.setQueryData(queryKey, items)
    },
    onError: (error) => {
      toast.apiError(t('Could not update the item'), error)
      void client.invalidateQueries({ queryKey, exact: true })
    },
  })
}

export function useCreateTrigger(teamId: string) {
  const client = useQueryClient()

  return useMutation({
    mutationKey: queryKeys.triggers(teamId),
    mutationFn: (input: CreateAgentTriggerInput) => api.agentCreateTrigger(input, teamId),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.triggers(teamId) }),
  })
}

export function useUpdateTrigger(teamId: string) {
  const client = useQueryClient()

  return useMutation({
    mutationKey: queryKeys.triggers(teamId),
    mutationFn: ({ id, patch }: { id: string; patch: UpdateAgentTriggerInput }) =>
      api.agentUpdateTrigger(id, patch, teamId),
    onSuccess: (updated, { id, patch }) => {
      clearFailureNotice(`trigger:${id}`)
      client.setQueriesData<AgentTrigger[]>({ queryKey: queryKeys.triggerList(teamId) }, (rows) =>
        rows?.map((row) => {
          if (row.id !== id) return row
          const scheduleChanged = patch.cronExpression !== undefined || patch.timeZone !== undefined
          const enabled = updated.enabled

          return {
            ...row,
            name: updated.name,
            messageTemplate: updated.messageTemplate,
            eventOnlyMessage: updated.eventOnlyMessage,
            cronExpression: updated.cronExpression,
            timeZone: updated.timeZone,
            expiresAt: updated.expiresAt,
            timeoutSeconds: updated.timeoutSeconds,
            stopPoints: updated.stopPoints,
            itemJobs: updated.itemJobs,
            requireQuote: updated.requireQuote,
            notifyMode: updated.notifyMode,
            newsRuns: updated.newsRuns,
            scheduledGate: updated.scheduledGate,
            precheck: updated.precheck,
            precheckState: updated.precheckState,
            updatedAt: updated.updatedAt,
            enabled,
            nextRunAt:
              enabled && row.triggerType === 'cron'
                ? (nextOccurrencesAfter(
                    updated.cronExpression ?? '',
                    new Date(),
                    1,
                    updated.timeZone,
                  )[0]?.toISOString() ?? null)
                : null,
            ...(scheduleChanged ? { scheduleDescription: undefined } : {}),
            ...(patch.enabled === true ? { executionAuthorizationError: undefined } : {}),
          }
        }),
      )
      void client.invalidateQueries({ queryKey: queryKeys.triggers(teamId) })
    },
    onError: (error, { id }) =>
      keepFailureNotice(
        `trigger:${id}`,
        toast.apiError(t('Could not update triggers. Try again.'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      ),
  })
}
