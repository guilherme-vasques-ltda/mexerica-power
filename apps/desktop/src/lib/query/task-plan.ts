import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { queryClient } from './client'
import { queryKeys } from './keys'

import type { PlanChange, PlanScope } from '../../mexerica/task-plan/contract'

function taskPlanQuery(scope: PlanScope) {
  return queryOptions({
    queryKey: queryKeys.taskPlan(scope.teamId, scope.sessionId, scope.userId),
    queryFn: () => window.api.mexericaTaskPlan(scope),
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
        if (!next) {
          toast.error(t('The plan changed. Review it before trying again.'))
          await queryClient.invalidateQueries({ queryKey })

          return
        }
        await queryClient.cancelQueries({ queryKey })
        queryClient.setQueryData(queryKey, next)
      },
      onError: (error: unknown) => toast.apiError(t('Could not save the plan'), error),
    },
    queryClient,
  )

  return { view: view.isError ? null : view.data, save }
}
