import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ProjectError, request } from '../projects/client'

import { cloudWorkKey } from './cloud-work'

import type { CloudWorkRow } from './cloud-work'

type Control = { sessionId: string; action: 'sleep' | 'resume' }

function stateLabel(row: CloudWorkRow) {
  if (row.state === undefined) return row.online ? t('Online') : t('Offline')

  return {
    starting: t('Starting…'),
    online: t('Online'),
    offline: t('Offline'),
    failed: t('Failed'),
    unknown: t('Not verified'),
  }[row.state]
}

export function ProjectCloudWork({
  teamId,
  projectId,
  work,
  available,
  onOpen,
}: {
  teamId: string
  projectId: string
  work: CloudWorkRow[]
  available: boolean
  onOpen: (sessionId: string) => void
}) {
  const [resuming, setResuming] = useState<string>()
  const control = useMutation(
    {
      mutationFn: (next: Control) =>
        request(teamId, { kind: 'cloudWorkControl', projectId, ...next }),
      onError: (error) => {
        const refused = error instanceof ProjectError && error.status === 409

        toast.apiError(t('Could not update computer'), error, {
          fallback: refused
            ? t('Try again in a moment.')
            : t('Check your connection and try again.'),
        })
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: cloudWorkKey(teamId) }),
    },
    queryClient,
  )

  return (
    <>
      <ul className="mt-1 max-h-32 space-y-1 overflow-auto">
        {work.map((row) => (
          <li key={row.sessionId} className="flex flex-wrap items-center justify-between gap-2">
            <Button
              size="xs"
              variant="ghost"
              onClick={() => onOpen(row.sessionId)}
              className="min-w-0"
            >
              <span className="truncate">{row.title || t('Untitled')}</span>
            </Button>
            <div className="flex shrink-0 items-center gap-2">
              <span>{stateLabel(row)}</span>
              {row.state === 'online' && (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={control.isPending}
                  onClick={() => control.mutate({ sessionId: row.sessionId, action: 'sleep' })}
                >
                  {t('Pause')}
                </Button>
              )}
              {(row.state === 'offline' || row.state === 'failed') && (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!available || control.isPending}
                  onClick={() => setResuming(row.sessionId)}
                >
                  {t('Resume')}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {resuming && (
        <ConfirmDialog
          open
          title={t('Resume')}
          description={t('Resuming uses your team’s Mexerica Cloud hours.')}
          confirmLabel={t('Resume')}
          onClose={() => setResuming(undefined)}
          onConfirm={() => {
            control.mutate({ sessionId: resuming, action: 'resume' })
            setResuming(undefined)
          }}
        />
      )}
    </>
  )
}
