import { useMutation, useQuery } from '@tanstack/react-query'

import { parseProjectVault } from '../../../../../shared/mexerica/project-vault'
import { toast } from '../../../../components/ui/toast'
import { useCurrentUser } from '../../../../hooks/useCurrentUser'
import { t } from '../../../../i18n'
import { queryClient } from '../../../../lib/query/client'
import { request } from '../../../projects/client'
import { projectKeys } from '../../../projects/queries'

import type { PlaceKey, ProjectVault } from '../../../../../shared/mexerica/project-vault'

/** The project's Vault page: what it holds, and the one change under way. */
export function useProjectVault(teamId: string, projectId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const key = [...projectKeys.all(teamId, userId), 'vault', projectId] as const
  const vault = useQuery(
    {
      queryKey: key,
      queryFn: async () =>
        parseProjectVault(await request(teamId, { kind: 'projectVault', projectId })),
      enabled: Boolean(teamId && userId),
      // Items come and go in the Vault itself.
      staleTime: 0,
    },
    queryClient,
  )
  const keep = (saved: ProjectVault) => {
    queryClient.setQueryData<ProjectVault>(key, saved)
  }
  const failed = (error: unknown) => {
    toast.apiError(t('Could not save your choice'), error)
    // Who sees the project may have changed: the page shows it before the next yes.
    void vault.refetch()
  }
  const choose = useMutation(
    {
      mutationFn: async (items: string[]) =>
        parseProjectVault(await request(teamId, { kind: 'chooseVault', projectId, items })),
      onSuccess: keep,
      onError: failed,
    },
    queryClient,
  )
  const place = useMutation(
    {
      mutationFn: async (change: PlaceKey) =>
        parseProjectVault(await request(teamId, { kind: 'placeVaultKey', projectId, ...change })),
      onSuccess: keep,
      onError: failed,
    },
    queryClient,
  )

  return { userId, vault, choose, place, saving: choose.isPending || place.isPending }
}
