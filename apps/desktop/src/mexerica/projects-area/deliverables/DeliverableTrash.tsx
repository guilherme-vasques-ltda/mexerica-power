import { useMutation, useQuery } from '@tanstack/react-query'
import { RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'

import { isDeliverableFull, isDeliverableForbidden } from './client'
import { listTrash, purgeTrashed, restoreTrashed } from './history'
import { authorName, commentDateLabel, KIND_ICONS, kindLabel } from './labels'
import { openDeliverablesPage } from './navigation'
import { deliverableKeys, refreshDeliverables, useDeliverableHistoryEnabled } from './queries'

import type { TrashedDeliverable } from './history'

/** The project trash (MEP-1307): what was deleted waits 30 days, then goes for good. Only shown
 *  where the server keeps one. */
export function DeliverableTrashButton({
  teamId,
  projectId,
}: {
  teamId: string
  projectId: string
}) {
  const enabled = useDeliverableHistoryEnabled(teamId)
  const [open, setOpen] = useState(false)

  if (!enabled) return null

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Trash2 className="size-3.5" aria-hidden />
        {t('Trash')}
      </Button>
      {open && (
        <DeliverableTrash teamId={teamId} projectId={projectId} onClose={() => setOpen(false)} />
      )}
    </>
  )
}

function DeliverableTrash({
  teamId,
  projectId,
  onClose,
}: {
  teamId: string
  projectId: string
  onClose: () => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const members = useTeamMembers(teamId)
  const [purging, setPurging] = useState<TrashedDeliverable | null>(null)
  const key = deliverableKeys.trash(teamId, userId, projectId)
  const trash = useQuery(
    { queryKey: key, queryFn: () => listTrash(teamId, projectId) },
    queryClient,
  )
  const failed = (error: unknown, title: string) => {
    if (isDeliverableFull(error))
      toast.error(t('This project already has the maximum number of deliverables.'))
    else if (isDeliverableForbidden(error)) toast.error(t('You cannot change this deliverable.'))
    else toast.apiError(title, error)
    void queryClient.invalidateQueries({ queryKey: key })
  }
  const restore = useMutation(
    {
      mutationFn: (row: TrashedDeliverable) => restoreTrashed(teamId, projectId, row.id),
      onSuccess: async (item) => {
        await queryClient.invalidateQueries({ queryKey: key })
        await refreshDeliverables(teamId, userId, projectId)
        toast.success(
          t('“{title}” is back in the deliverables', { title: item.title }),
          undefined,
          {
            action: {
              label: t('Open'),
              onClick: () => openDeliverablesPage(teamId, projectId, item.id),
            },
          },
        )
      },
      onError: (error: unknown) => failed(error, t('Could not restore the deliverable')),
    },
    queryClient,
  )
  const purge = useMutation(
    {
      mutationFn: (row: TrashedDeliverable) => purgeTrashed(teamId, projectId, row.id),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
      onError: (error: unknown) => failed(error, t('Could not delete the deliverable')),
    },
    queryClient,
  )
  const busy = restore.isPending || purge.isPending
  const rows = trash.data ?? []

  return (
    <Modal open onClose={busy ? undefined : onClose} title={t('Trash')} width={640}>
      <div className="space-y-3 p-4 text-sm text-main">
        <p className="text-[12.5px] text-secondary">
          {t(
            'Deleted deliverables wait here for 30 days with their comments and versions, then are deleted for good.',
          )}
        </p>
        {trash.isLoading && <p role="status">{t('Loading…')}</p>}
        {trash.isError && <p className="text-error">{t('Could not load the trash')}</p>}
        {trash.data && !rows.length && <p className="text-secondary">{t('The trash is empty')}</p>}
        <ul className="divide-y divide-line-control/70">
          {rows.map((row) => {
            const Icon = KIND_ICONS[row.kind]
            const who = authorName({ by: 'person', userId: row.deletedBy }, userId, members)

            return (
              <li key={row.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <Icon className="size-4 shrink-0 text-tertiary" aria-label={kindLabel(row.kind)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{row.title}</p>
                  <p className="text-[11.5px] text-tertiary">
                    {t('Deleted by {name} · {date}', {
                      name: who,
                      date: commentDateLabel(row.deletedAt),
                    })}
                    {' · '}
                    {t('Deleted for good on {date}', { date: commentDateLabel(row.purgeAfter) })}
                  </p>
                </div>
                {row.canManage && (
                  <span className="flex gap-1.5">
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => restore.mutate(row)}
                    >
                      <RotateCcw className="size-3" aria-hidden />
                      {t('Restore')}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setPurging(row)}
                    >
                      {t('Delete forever')}
                    </Button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      <ConfirmDialog
        open={Boolean(purging)}
        destructive
        title={t('Delete “{title}” for good?', { title: purging?.title ?? '' })}
        description={t(
          'Its text, comments and versions are deleted for everyone. This cannot be undone.',
        )}
        confirmLabel={t('Delete forever')}
        onClose={() => setPurging(null)}
        onConfirm={() => {
          if (purging) purge.mutate(purging)
          setPurging(null)
        }}
      />
    </Modal>
  )
}
