// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { SharedCommand, SharedSummary } from './contract'

const prefix = (teamId: string, userId: string | undefined) => [
  ...queryKeys.team(teamId),
  'shared-projects',
  userId,
]
const send = (teamId: string, request: SharedCommand) =>
  window.api.projectMemory(teamId, { kind: 'sync', request })

export const sharedLabel = ({ name, id }: SharedSummary) => `${name} · ${id.slice(-8)}`
export function roleLabel(role: SharedSummary['role']) {
  if (role === 'owner') return t('Owner')

  return role === 'reader' ? t('Reader') : t('Editor')
}

const fresh = {
  gcTime: 0,
  staleTime: 0,
  retry: false,
  refetchOnWindowFocus: 'always' as const,
  refetchInterval: 30_000,
}

export function useSharedDirectory(teamId: string, enabled = true) {
  const user = useCurrentUser()

  return useQuery(
    {
      ...fresh,
      queryKey: [...prefix(teamId, user?.id), 'index'],
      queryFn: async () => {
        const { directory } = await send(teamId, { action: 'list' })

        if (!directory) throw new Error('Unavailable project directory')

        return directory
      },
      enabled: Boolean(user?.id) && enabled,
    },
    queryClient,
  )
}
export function useSharedDetail(teamId: string, id: string) {
  const user = useCurrentUser()

  return useQuery(
    {
      ...fresh,
      queryKey: [...prefix(teamId, user?.id), 'item', id],
      queryFn: async () => {
        const { shared } = await send(teamId, { action: 'read', id })

        if (shared?.id !== id) throw new Error('Unavailable project')

        return shared
      },
      enabled: Boolean(user?.id && id),
    },
    queryClient,
  )
}

export function useSaveShared(teamId: string, close: () => void) {
  const user = useCurrentUser()

  return useMutation(
    {
      gcTime: 0,
      mutationFn: (cmd: SharedCommand) => send(teamId, cmd),
      onSuccess: (result) => {
        if (result.conflict)
          return toast.error(t('Project settings changed. Reopen to review them.'))
        if (result.sensitive)
          return toast.error(t('Remove credentials and local paths before syncing.'))
        close()
      },
      onError: (error) =>
        toast.apiError(t('Could not update project memory'), error, { fallback: t('Try again.') }),
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: prefix(teamId, user?.id) })
      },
    },
    queryClient,
  )
}
