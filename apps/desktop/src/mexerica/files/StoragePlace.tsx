import { HardDrive } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'

import { fileCount } from './labels'
import { ServiceLogo } from './ServicePicker'
import { useConnectPage, useStorageMoves, useStoragePlaceChange } from './use-storage-place'

import type { ConnectedBucket } from './connect'
import type { StorageMove } from './places'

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

function Destination({ connection }: { connection: ConnectedBucket | null | undefined }) {
  if (!connection || connection.state === 'retired')
    return (
      <div className="flex items-start gap-3">
        <HardDrive aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-secondary" />
        <p className="text-[14px] font-medium text-main">{t('Mexerica storage')}</p>
      </div>
    )

  return (
    <div className="flex items-start gap-3">
      <ServiceLogo id={connection.service} />
      <div className="min-w-0 space-y-1">
        <p className="break-words text-[14px] font-medium text-main">
          {t('Your bucket “{bucket}” ({service})', {
            bucket: connection.bucket,
            service: connection.label,
          })}
        </p>
        {connection.state === 'reconnect' ? (
          <p className="text-[13px] text-warning">
            {t('Your bucket needs to be connected again.')}
          </p>
        ) : (
          <p className="text-[13px] text-success">{t('Connected')}</p>
        )}
      </div>
    </div>
  )
}

function StorageMoves({
  teamId,
  canChange,
  waitingForPlace,
}: {
  teamId: string
  canChange: boolean
  waitingForPlace: boolean
}) {
  const moves = useStorageMoves(teamId)
  const change = useStoragePlaceChange(teamId)
  const [confirming, setConfirming] = useState(false)
  const move = moves.data?.[0]
  const kept = move && (move.state === 'copied' || move.state === 'cancelled') ? move.oldCopies : 0
  const canStart = !move || move.state === 'done' || (move.state === 'cancelled' && kept === 0)
  const disabled = change.isPending || !canChange

  return (
    <section className="space-y-2 rounded-lg bg-surface-raised p-4">
      <h2 className="text-[15px] font-semibold text-main">{t('Files you already have')}</h2>
      {moves.isError ? (
        <LoadFailed
          message={t('Could not load file moves.')}
          onRetry={() => void moves.refetch()}
        />
      ) : moves.isPending || waitingForPlace ? (
        <p className="text-[13px] text-secondary">{t('Loading…')}</p>
      ) : (
        <>
          {canStart && (
            <p className="max-w-prose text-[13px] text-secondary">
              {t(
                'Moves the files you already have in this team to where new files go. The old copies stay until you say yes.',
              )}
            </p>
          )}
          <div role="status" className="space-y-1">
            {move && <p className="text-[13px] text-main">{progress(move)}</p>}
            {kept > 0 && (
              <p className="text-[12px] text-secondary">
                {t('{files} moved. Their old copies are still kept.', { files: fileCount(kept) })}
              </p>
            )}
          </div>
          {move && move.failures.length > 0 && (
            <ul className="list-disc space-y-0.5 ps-5 text-[13px] text-secondary">
              {move.failures.slice(0, 10).map((failure) => (
                <li key={failure.fileId} className="break-words">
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
                disabled={disabled}
                onClick={() => change.mutate({ kind: 'startMove' })}
              >
                {t('Move my files here')}
              </Button>
            )}
            {move?.state === 'copying' && (
              <Button
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() => change.mutate({ kind: 'cancelMove', moveId: move.id })}
              >
                {t('Stop')}
              </Button>
            )}
            {kept > 0 && (
              <Button
                size="sm"
                variant="destructive"
                disabled={disabled}
                onClick={() => setConfirming(true)}
              >
                {t('Delete old copies')}
              </Button>
            )}
          </div>
        </>
      )}
      <AppAlertDialog
        open={confirming && canChange && moves.isSuccess}
        destructive
        title={t('Delete the old copies?')}
        description={t(
          'The {files} already moved stay where new files go. Their old copies are deleted for good and this cannot be undone.',
          { files: fileCount(kept) },
        )}
        confirmLabel={t('Delete old copies')}
        onConfirm={async () => {
          if (move && canChange && moves.isSuccess)
            await change.mutateAsync({ kind: 'confirmMove', moveId: move.id })
        }}
        onClose={() => setConfirming(false)}
      />
    </section>
  )
}

export function StoragePlace({ teamId }: { teamId: string }) {
  const place = useConnectPage(teamId)

  return (
    <div className="space-y-5" data-testid="storage-place">
      <section className="space-y-2 rounded-lg bg-surface-raised p-4">
        <h2 className="text-[15px] font-semibold text-main">{t('Where new files go')}</h2>
        {place.isError && (
          <LoadFailed
            message={t('Could not load your storage.')}
            onRetry={() => void place.refetch()}
          />
        )}
        {place.isPending && <p className="text-[13px] text-secondary">{t('Loading…')}</p>}
        {place.isSuccess && <Destination connection={place.data.connection} />}
      </section>
      <StorageMoves teamId={teamId} canChange={place.isSuccess} waitingForPlace={place.isPending} />
    </div>
  )
}
