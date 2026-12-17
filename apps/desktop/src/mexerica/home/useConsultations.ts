import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { useEngineEnabled } from '../engine/useEngineEnabled'

import { homeKeys } from './queries'

import type { AgentConversation } from '../../api/agent-types'
import type { Change, Consultations, Scope } from '../engine/consultations'

const consultationsQuery = (scope: Scope) =>
  queryOptions({
    queryKey: homeKeys.consultations(scope.teamId, scope.userId),
    queryFn: () => window.api.consultations(scope),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: ({ state }) => {
      if (!state.data) return 300000

      return state.data.items.some((row) => row.status === 'running') ? 5000 : 15000
    },
  })

type Parent = Pick<
  AgentConversation,
  'sessionId' | 'teamId' | 'avatar' | 'title' | 'kind' | 'isOwner'
>

export function consultationRows(scope: Scope, data: Consultations, sessions: Parent[]) {
  const names = new Map<string, string>()
  const used = new Set<string>()
  const ambiguous = new Set<string>()

  for (const session of sessions) {
    if (
      !isBotRow(session) ||
      session.isOwner === false ||
      (session.teamId && session.teamId !== scope.teamId)
    )
      continue
    const name = session.title.trim()

    if (!name) continue
    names.set(session.sessionId, name)
    if (used.has(name)) ambiguous.add(name)
    used.add(name)
  }
  const eligible = data.eligible.filter(({ sessionId }) => {
    const name = names.get(sessionId)

    return name && !ambiguous.has(name)
  })

  return data.items.length || eligible.length ? { items: data.items, eligible, names, scope } : null
}

export function useConsultations(teamId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const enabled = useEngineEnabled() && Boolean(teamId && userId)
  const scope = { teamId, userId }
  const query = useQuery({ ...consultationsQuery(scope), enabled }, queryClient)
  const sessions = useQuery({ ...agentSessionsQuery(teamId), enabled: false }, queryClient)
  const data = enabled && query.isSuccess ? query.data : null

  return data ? consultationRows(scope, data, sessions.data ?? []) : null
}

export function useChangeConsultation(scope: Scope) {
  return useMutation(
    {
      gcTime: 0,
      networkMode: 'always',
      mutationFn: (change: Change) => window.api.consultation(scope, change),
      onSuccess: (item) => {
        if (!item) toast.error(t('Could not update the consultation'))
      },
      onError: (error) => toast.apiError(t('Could not update the consultation'), error),
      onSettled: () =>
        queryClient.invalidateQueries({
          queryKey: homeKeys.consultations(scope.teamId, scope.userId),
        }),
    },
    queryClient,
  )
}
