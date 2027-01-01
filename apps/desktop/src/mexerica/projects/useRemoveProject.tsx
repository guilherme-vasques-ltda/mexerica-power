import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { removeProject } from './client'
import { refreshProjects } from './queries'
import { projectGone } from './save-error'

import type { ServerProject } from './contract'

/** Deletes a project once the person confirms what goes with it. */
export function useRemoveProject(
  teamId: string,
  project: ServerProject | undefined,
  onRemoved: () => void,
) {
  const userId = useCurrentUser()?.id ?? ''
  const [asking, setAsking] = useState(false)
  const remove = useMutation(
    {
      mutationFn: () => removeProject(teamId, project?.id ?? ''),
      onSuccess: async () => {
        await refreshProjects(teamId, userId)
        onRemoved()
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not delete the project'), projectGone(error)),
    },
    queryClient,
  )

  return {
    ask: () => setAsking(true),
    pending: remove.isPending,
    dialog: asking && project && (
      <AppAlertDialog
        open
        title={t('Delete {name}?', { name: project.name })}
        description={`${t(
          'If the project has its own Bot, that Bot and the tasks it opened are archived, even if still running. Other tasks and Bots stay, without the project. Clones already on computers are not deleted.',
        )} ${t('Workflow runs still open are cancelled.')}${
          project.driveFolder || project.personalDriveFolder
            ? ` ${t('The folder in Drive stays, with everything in it.')}`
            : ''
        }`}
        confirmLabel={t('Delete project')}
        destructive
        onConfirm={() => remove.mutate()}
        onClose={() => setAsking(false)}
      />
    ),
  }
}
