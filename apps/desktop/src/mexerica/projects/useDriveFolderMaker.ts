import { useMutation } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { useDriveBrowser } from '../drive/browser'

import { makeDriveFolder } from './home-client'
import { refreshProjects, useCapability } from './queries'
import { projectGone } from './save-error'

import type { ServerProject } from './contract'

/** Makes a project's folder in Drive, where the server does it and the person has a Drive. */
export function useDriveFolderMaker(teamId: string, onMade?: (saved: ServerProject) => void) {
  const userId = useCurrentUser()?.id ?? ''
  const offered = useCapability(teamId, 'ownFolder')
  const { available } = useDriveBrowser(teamId, userId, offered)
  const { mutate, isPending } = useMutation(
    {
      mutationFn: (projectId: string) => makeDriveFolder(teamId, projectId),
      onSuccess: async (saved) => {
        onMade?.(saved)
        await refreshProjects(teamId, userId)
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not create the folder in Drive'), projectGone(error), {
          fallback: t('Try again in a moment.'),
        }),
    },
    queryClient,
  )

  return {
    offered: available,
    pending: isPending,
    make: mutate,
    /** The project is there and its folder is not: said once, with the way to try again. */
    failedWith: (projectId: string) =>
      toast.error(t('The project was created, but its folder in Drive was not.'), undefined, {
        action: { label: t('Try again'), onClick: () => mutate(projectId) },
      }),
  }
}
