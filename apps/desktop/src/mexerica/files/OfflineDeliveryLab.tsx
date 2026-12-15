import { OfflineQueuedStrip } from '../../components/agent/panel/OfflineQueuedStrip'
import { fileNameFromPath } from '../../components/agent/panel/textUtils'
import { UploadedFilesCard } from '../../components/agent/panel/uploadedFilesCard'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { TransferUploadPart } from '../../components/agent/panel/parts'
import type { DeliveryDraft } from './offline-delivery-model'

function attachmentStatus(
  entry: DeliveryDraft['files'][number],
  offline: boolean,
  progress?: number,
) {
  switch (entry.status) {
    case 'changed':
    case 'expired':
      return 'failed'
    case 'pending':
      return 'waiting'
    case 'ready':
      return 'done'
    case 'unconfirmed':
      return !offline && progress !== undefined && progress < 100 ? 'uploading' : 'confirming'
  }
}

export function OfflineDeliveryLab({
  items,
  offline,
  busy,
  progress,
  onAction,
  onDiscard,
  onReselect,
  onCancelFile,
}: {
  items: DeliveryDraft[]
  offline: boolean
  busy?: boolean
  progress: Readonly<Record<string, number>>
  onAction: (id: string) => void
  onDiscard: (id: string) => void
  onReselect?: (draftId: string, fileId: string) => void
  onCancelFile?: (draftId: string, fileId: string) => void
}) {
  if (!items.length) return null
  const first = items[0]!
  const part: TransferUploadPart = {
    type: 'transfer-upload',
    groupId: '',
    draftId: first.id,
    status: 'uploading',
    files: first.files.map((file) => {
      const value = busy ? progress[file.selection.uploadId] : undefined
      const status = attachmentStatus(file, offline, value)

      return {
        fileName: fileNameFromPath(file.selection.path),
        size: file.selection.size,
        status,
        ...(status === 'uploading' && value !== undefined ? { progress: value } : {}),
      }
    }),
  }

  return (
    <section className="space-y-2">
      {part.files.length > 0 && <UploadedFilesCard part={part} />}
      {onCancelFile &&
        first.files.map(
          ({ selection }, index) =>
            part.files[index]?.status === 'uploading' && (
              <Button
                key={selection.uploadId}
                type="button"
                size="xs"
                variant="ghost"
                aria-label={`${t('Cancel')}: ${fileNameFromPath(selection.path)}`}
                onClick={() => onCancelFile(first.id, selection.uploadId)}
              >
                {`${t('Cancel')} · ${fileNameFromPath(selection.path)}`}
              </Button>
            ),
        )}
      {onReselect &&
        first.status === 'waiting' &&
        first.files
          .filter((file) => file.status === 'changed' || file.status === 'expired')
          .map(({ selection }) => (
            <Button
              key={selection.uploadId}
              type="button"
              size="xs"
              variant="ghost"
              aria-label={`${t('Choose file')}: ${fileNameFromPath(selection.path)}`}
              disabled={busy}
              onClick={() => onReselect(first.id, selection.uploadId)}
            >
              {`${t('Choose file')} · ${fileNameFromPath(selection.path)}`}
            </Button>
          ))}
      <OfflineQueuedStrip
        items={items.map(({ id, text, status }) => ({
          id,
          text,
          state: status === 'unconfirmed' ? 'unconfirmed' : 'offline',
        }))}
        offline={offline}
        busy={busy}
        onTry={(item) => onAction(item.id)}
        onDiscard={(id) => onDiscard(id)}
        checkOnly={({ id }) =>
          items.some(
            (item) => item.id === id && item.files.some((file) => file.status === 'unconfirmed'),
          )
        }
        canDiscard={({ id }) =>
          items.some(
            (item) =>
              item.id === id &&
              item.status === 'waiting' &&
              item.files.every((file) => file.status !== 'unconfirmed'),
          )
        }
      />
    </section>
  )
}
