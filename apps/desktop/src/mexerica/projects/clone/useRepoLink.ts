import { useMutation } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ProjectError } from '../client'
import { locateRepository, unlinkRepository } from '../folders-client'

import type { LinkRefusal, ThisComputer } from '../../../../shared/mexerica/project-folders'
import type { LinkControl } from './RepoLink'

const REFUSALS: Record<LinkRefusal, (repo: string) => string> = {
  other_repository: (repo) =>
    t('That folder is not {repo}. Choose the one that has this repository.', { repo }),
  too_broad: () => t('Choose the folder of this repository only.'),
}

const refusal = (error: unknown) =>
  error instanceof ProjectError && error.code !== undefined && error.code in REFUSALS
    ? REFUSALS[error.code as LinkRefusal]
    : undefined

/** Locating, changing and letting go of a repository's own folder on this computer. */
export function useRepoLink(
  teamId: string,
  projectId: string,
  onChanged: (next: ThisComputer) => Promise<void>,
): LinkControl {
  const locate = useMutation(
    {
      mutationFn: (fullName: string) => locateRepository(teamId, projectId, fullName),
      onSuccess: onChanged,
      onError: (error: unknown, fullName) => {
        const says = refusal(error)

        if (says) toast.error(says(fullName))
        else toast.apiError(t('Could not change the folder'), error)
      },
    },
    queryClient,
  )
  const unlink = useMutation(
    {
      mutationFn: (fullName: string) => unlinkRepository(teamId, projectId, fullName),
      onSuccess: async (next) => {
        await onChanged(next)
        toast.success(t('Unlinked. The folder and its files are still on this computer.'))
      },
      onError: (error: unknown) => toast.apiError(t('Could not change the folder'), error),
    },
    queryClient,
  )

  return {
    busy: locate.isPending || unlink.isPending,
    onLocate: (fullName) => locate.mutate(fullName),
    onUnlink: (fullName) => unlink.mutate(fullName),
  }
}
