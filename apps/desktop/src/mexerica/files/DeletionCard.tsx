import { AlertTriangle } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { filesOfRequest } from './deletion-files'
import { fileCount, size } from './labels'

import type { DeletionRequest, StoredFile } from './contract'

/** A Bot's request to delete files for good: what is lost, and the person's yes or no. */
export function DeletionCard({
  request,
  known,
  onConfirm,
  onDecline,
  pending,
}: {
  request: DeletionRequest
  known: StoredFile[]
  onConfirm: () => void
  onDecline: () => void
  pending: boolean
}) {
  const { found, unknown } = filesOfRequest(request, known)

  return (
    <div
      className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5"
      data-testid="deletion-request"
    >
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-main">
        <AlertTriangle className="size-3.5 shrink-0 text-warning" strokeWidth={1.8} />
        {t('The Bot asks to delete files for good')}
      </p>
      {request.reason && <p className="text-[12px] text-secondary">“{request.reason}”</p>}
      <p className="text-[12px] text-main">
        {t('What will be lost: {files}, {size}. This cannot be undone.', {
          files: fileCount(request.fileIds.length),
          size: size(request.bytes),
        })}
      </p>
      <p className="text-[12px] text-secondary">
        {t(
          'If these files are in a bucket of your own, older versions and copies left there stay with whoever owns that bucket.',
        )}
      </p>
      {found.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-secondary">
          {found.slice(0, 10).map((file) => (
            <li key={file.id} className="truncate">
              {file.name} · {size(file.size)}
            </li>
          ))}
        </ul>
      )}
      {found.length > 10 || unknown > 0 ? (
        <p className="text-[12px] text-tertiary">
          {t('and {count} more', { count: Math.max(0, found.length - 10) + unknown })}
        </p>
      ) : null}
      {request.confirmed && (
        <p className="text-[12px] text-secondary">
          {t('You already confirmed. The deletion stopped before it finished.')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {!request.confirmed && (
          <Button size="sm" variant="secondary" onClick={onDecline} disabled={pending}>
            {t('Decline')}
          </Button>
        )}
        <Button size="sm" variant="destructive" onClick={onConfirm} disabled={pending}>
          {request.confirmed ? t('Finish deleting') : t('Confirm')}
        </Button>
      </div>
    </div>
  )
}
