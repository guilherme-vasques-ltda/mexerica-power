// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { queryClient } from './client'
import { queryKeys } from './keys'

import type {
  ImproveDraftCreate,
  ImproveDraftDecide,
  ImproveDraftView,
  ImproveScope,
} from '../../mexerica/improve-draft/contract'

function improveDraftsQuery(scope: ImproveScope) {
  return queryOptions({
    queryKey: queryKeys.improveDrafts(scope.teamId, scope.sessionId, scope.userId),
    queryFn: async () => {
      const next = await window.api.mexericaImproveDraft(scope, { kind: 'list' }).catch(() => null)

      if (next === 'retry') throw new Error('Improvement drafts temporarily unavailable')
      if (!Array.isArray(next)) return null

      return next
    },
    enabled: Boolean(scope.teamId && scope.sessionId && scope.userId),
    staleTime: 0,
    gcTime: 0,
  })
}

export function useImproveDrafts(scope: ImproveScope) {
  const options = improveDraftsQuery(scope)
  const { queryKey } = options
  const list = useQuery(options, queryClient)

  const create = useMutation(
    {
      mutationFn: (input: ImproveDraftCreate) =>
        window.api.mexericaImproveDraft(scope, { kind: 'create', ...input }),
      onSuccess: async (next) => {
        if (!next || typeof next === 'string' || Array.isArray(next)) {
          toast.error(t('Could not save improvement draft|improveDraft'))
          await queryClient.invalidateQueries({ queryKey })

          return
        }
        queryClient.setQueryData<ImproveDraftView[] | null>(queryKey, (current) =>
          current ? [next, ...current.filter((item) => item.id !== next.id)] : [next],
        )
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not save improvement draft|improveDraft'), error),
    },
    queryClient,
  )

  const decide = useMutation(
    {
      mutationFn: (input: ImproveDraftDecide) =>
        window.api.mexericaImproveDraft(scope, { kind: 'decide', ...input }),
      onSuccess: async (next) => {
        if (next === 'security_blocked') {
          toast.error(t('Draft failed security checks and cannot be approved.|improveDraft'))
          await queryClient.invalidateQueries({ queryKey })

          return
        }
        if (next === 'conflict' || !next || typeof next === 'string' || Array.isArray(next)) {
          toast.error(t('This draft changed. Review the latest version first.|improveDraft'))
          await queryClient.invalidateQueries({ queryKey })

          return
        }
        queryClient.setQueryData<ImproveDraftView[] | null>(queryKey, (current) =>
          current ? current.map((item) => (item.id === next.id ? next : item)) : [next],
        )
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not update improvement draft|improveDraft'), error),
    },
    queryClient,
  )

  return { drafts: list.data, create, decide }
}
