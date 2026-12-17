import { useMutation } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { BergaError } from '../client'

import { resetDirector, saveDirector, wakeDirector } from './director-client'
import { directorKeys } from './director-queries'

import type { DirectorSettingsPatch, DirectorView } from './director-types'

export type DirectorChange = Omit<DirectorSettingsPatch, 'revision' | 'locale'>

/** A save another window beat: the settings are read again, and the person is told. */
export const isStaleRevision = (error: unknown) =>
  error instanceof BergaError && error.status === 409

/**
 * The window's writes. Every save carries the revision it was made on; a stale one comes back as
 * 409 and the view is read again instead of overwriting what changed elsewhere.
 */
export function useDirectorWrites(teamId: string, userId: string, view: DirectorView | undefined) {
  const key = directorKeys.view(teamId, userId)
  const done = (next: DirectorView) => {
    queryClient.setQueryData(key, next)
    void queryClient.invalidateQueries({ queryKey: directorKeys.log(teamId, userId) })
  }
  const save = useMutation(
    {
      mutationFn: (change: DirectorChange) => {
        if (!view) throw new Error('Missing director')

        return saveDirector(teamId, { revision: view.revision, locale, ...change })
      },
      networkMode: 'always',
      onSuccess: done,
      onError: (error) => {
        if (isStaleRevision(error)) toast.info(t('Settings changed elsewhere. Refreshed.'))
        else toast.apiError(t('Could not save the Director settings.'), error)
        void queryClient.invalidateQueries({ queryKey: key })
      },
    },
    queryClient,
  )
  const wake = useMutation(
    {
      mutationFn: (kind: 'now' | 'sweep') => wakeDirector(teamId, kind, locale),
      networkMode: 'always',
      onSuccess: done,
      onError: (error) => toast.apiError(t('Could not wake the Director.'), error),
    },
    queryClient,
  )
  const reset = useMutation(
    {
      mutationFn: () => resetDirector(teamId),
      networkMode: 'always',
      onSuccess: (next) => {
        done(next)
        toast.info(t('The Director starts its conversation over.'))
      },
      onError: (error) => toast.apiError(t('Could not restart the conversation.'), error),
    },
    queryClient,
  )

  return { save, wake, reset, busy: save.isPending || wake.isPending || reset.isPending }
}

export type DirectorWrites = ReturnType<typeof useDirectorWrites>
