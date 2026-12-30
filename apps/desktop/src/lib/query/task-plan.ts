import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { queryClient } from './client'
import { queryKeys } from './keys'

import type { PlanChange, PlanScope } from '../../mexerica/task-plan/contract'

function taskPlanQuery(scope: PlanScope) {
  return queryOptions({
    queryKey: queryKeys.taskPlan(scope.teamId, scope.sessionId, scope.userId),
    queryFn: async () => {
      const next = await window.api.mexericaTaskPlan(scope).catch(() => null)

      if (next === 'retry') throw new Error('Task plan refresh temporarily unavailable')

      return next === 'unavailable' ? null : next
    },
    enabled: Boolean(scope.teamId && scope.sessionId && scope.userId),
    staleTime: 0,
    gcTime: 0,
    refetchInterval: (query) => (query.state.data ? 30_000 : false),
  })
}

export function useTaskPlan(scope: PlanScope) {
  const options = taskPlanQuery(scope)
  const { queryKey } = options
  const view = useQuery(options, queryClient)
  const save = useMutation(
    {
      mutationFn: (change: PlanChange) => window.api.mexericaTaskPlan(scope, change),
      onSuccess: async (next) => {
        if (next === null) {
          toast.error(t('The plan changed. Review it before trying again.'))
          await queryClient.invalidateQueries({ queryKey })

          return
        }
        if (next === 'retry') return

        await queryClient.cancelQueries({ queryKey })
        if (next === 'unavailable') {
          queryClient.setQueryData(queryKey, null)
          toast.error(t('Could not save the plan'))
        } else {
          queryClient.setQueryData(queryKey, (current) => (current ? next : current))
        }
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not save the plan'), error, {
          fallback: t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )

  return { view: view.data, save }
}
