// Starting private notes over (MEP-501), for a person who lost every device that read them. They
// type the confirmation word knowing the old private notes in this team are deleted for good.
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { startPrivateNotesOver } from './client'
import { projectKeys } from './queries'

export function PrivateStartOver({ teamId, userId }: { teamId: string; userId: string }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const word = t('START OVER')
  const start = useMutation(
    {
      mutationFn: () => startPrivateNotesOver(teamId),
      onSuccess: async () => {
        setOpen(false)
        setTyped('')
        await queryClient.invalidateQueries({ queryKey: projectKeys.all(teamId, userId) })
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not start your private notes over'), error),
    },
    queryClient,
  )

  if (!open)
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {t('Lost every device that read these notes? Start over')}
      </Button>
    )

  return (
    <div className="space-y-1.5 rounded-lg border border-status-danger/40 p-2.5 text-[12px]">
      <p className="text-warning">
        {t(
          'Starting over makes a new key on this computer and deletes every private note you kept in this team. Nobody can recover them, not even you. Do this only if no other device of yours reads them.',
        )}
      </p>
      <p className="text-secondary">{t('Type {word} to confirm.', { word })}</p>
      <input
        aria-label={t('Confirm')}
        className={`${fieldClass} w-full p-2`}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={start.isPending}
          onClick={() => setOpen(false)}
        >
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={start.isPending || typed.trim() !== word}
          onClick={() => start.mutate()}
        >
          {t('Delete my private notes and start over')}
        </Button>
      </div>
    </div>
  )
}
