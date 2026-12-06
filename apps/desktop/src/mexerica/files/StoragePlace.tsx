import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { fileCount } from './labels'
import { useStoragePlace, useStoragePlaceChange } from './use-storage-place'

import type { StorageConnection, StorageMove } from './places'

function destination(connection: StorageConnection | null) {
  return connection && connection.state !== 'retired'
    ? t('Your bucket “{bucket}” ({service})', {
        bucket: connection.bucket,
        service: connection.label,
      })
    : t('Mexerica storage')
}

function progress(move: StorageMove) {
  switch (move.state) {
    case 'copying':
      return t('Moving your files: {copied} of {total}', {
        copied: move.copied,
        total: move.total,
      })
    case 'cleaning':
      return t('Deleting the old copies…')
    case 'done':
      return t('Your files were moved.')
    case 'cancelled':
      return move.stoppedByChange
        ? t('The move stopped because where new files go changed.')
        : t('The move was stopped.')
    case 'copied':
      return t('Your files were copied.')
  }
}

/**
 * Where the person's new files go in this team, and moving the ones they already have there: its
 * progress, the files that did not move, stopping it, and the yes that deletes the old copies.
 */
export function StoragePlace({ teamId }: { teamId: string }) {
  const { connection, move, ready } = useStoragePlace(teamId, true)
  const change = useStoragePlaceChange(teamId)
  const [confirming, setConfirming] = useState(false)

  if (!ready) return null
  const kept = move && (move.state === 'copied' || move.state === 'cancelled') ? move.oldCopies : 0
  const canStart = !move || move.state === 'done' || (move.state === 'cancelled' && kept === 0)

  return (
    <section
      className="space-y-1.5 rounded-lg border border-line-control px-3 py-2.5"
      data-testid="storage-place"
    >
      <p className="text-[13px] font-medium text-main">{t('Where new files go')}</p>
      <p className="text-[12px] text-secondary">{destination(connection)}</p>
      {connection?.state === 'reconnect' && (
        <p className="text-[12px] text-warning">{t('Your bucket needs to be connected again.')}</p>
      )}
      {move && <p className="text-[12px] text-main">{progress(move)}</p>}
      {kept > 0 && (
        <p className="text-[12px] text-secondary">
          {t('{files} moved. Their old copies are still kept.', { files: fileCount(kept) })}
        </p>
      )}
      {move && move.failures.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-secondary">
          {move.failures.slice(0, 10).map((failure) => (
            <li key={failure.fileId} className="truncate">
              {failure.name ?? t('A file')} ·{' '}
              {failure.retrying ? t('trying again') : t('could not be moved')}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {canStart && (
          <Button
            size="sm"
            variant="secondary"
            disabled={change.isPending}
            onClick={() => change.mutate({ kind: 'startMove' })}
          >
            {t('Move my files here')}
          </Button>
        )}
        {move?.state === 'copying' && (
          <Button
            size="sm"
            variant="secondary"
            disabled={change.isPending}
            onClick={() => change.mutate({ kind: 'cancelMove', moveId: move.id })}
          >
            {t('Stop')}
          </Button>
        )}
        {kept > 0 && (
          <Button
            size="sm"
            variant="destructive"
            disabled={change.isPending}
            onClick={() => setConfirming(true)}
          >
            {t('Delete old copies')}
          </Button>
        )}
      </div>
      {canStart && (
        <p className="text-[12px] text-tertiary">
          {t(
            'Moves the files you already have in this team to where new files go. The old copies stay until you say yes.',
          )}
        </p>
      )}
      <AppAlertDialog
        open={confirming}
        destructive
        title={t('Delete the old copies?')}
        description={t(
          'The {files} already moved stay where new files go. Their old copies are deleted for good and this cannot be undone.',
          { files: fileCount(kept) },
        )}
        confirmLabel={t('Delete old copies')}
        onConfirm={async () => {
          if (move) await change.mutateAsync({ kind: 'confirmMove', moveId: move.id })
        }}
        onClose={() => setConfirming(false)}
      />
    </section>
  )
}
