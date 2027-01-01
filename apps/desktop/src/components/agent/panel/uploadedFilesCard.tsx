// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { CircleAlert, File, Folder, Loader2 } from 'lucide-react'

import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { useReportVisibleError } from '../../VisibleErrorReporter'

import { attachmentDraftActions } from './attachmentDraft'
import { filesBesidePreviews, previewKind } from './transferDownloads'
import { TransferPreviews } from './transferPreviews'
import { UploadingPreviews } from './UploadingPreviews'

import type { TransferUploadPart } from './parts'
import type { TransferFailure } from './transferDownloads'

// User-uploaded files. Bytes already live in the transfer store;
// the agent pulls them into its sandbox. Read-only card (no actions here).
// Media preview above it; the card lists only the rest, or is dropped when none is left.
export function UploadedFilesCard({
  part,
  teamId,
  channelId,
  alignEnd = true,
}: {
  part: TransferUploadPart
  teamId?: string
  /** See TransferPreviews: a chat's uploads load through the chat. */
  channelId?: string
  /** Right-aligned, as the viewer's own files are. */
  alignEnd?: boolean
}) {
  if (part.draftId) return <PendingAttachments part={part} />
  const readTeam =
    part.status !== 'uploading' && part.status !== 'error' && part.groupId ? teamId : undefined

  if (!readTeam) return <UploadedFilesList part={part} rows={part.files} />
  const expected = part.archive ? 0 : part.files.filter((f) => previewKind(f)).length
  const files = (
    <TransferPreviews
      teamId={readTeam}
      groupId={part.groupId}
      expected={expected}
      alignEnd={alignEnd}
      channelId={channelId}
    >
      {(previewed, failure, reread) => {
        const rows = part.archive ? part.files : filesBesidePreviews(part.files, previewed)

        return (
          rows.length > 0 && (
            <UploadedFilesList part={part} rows={rows} failure={failure} onRetry={reread} />
          )
        )
      }}
    </TransferPreviews>
  )

  // No previews to line up with: the list places itself.
  if (expected === 0) return files

  return (
    <div
      className={clsx(
        'flex max-w-[480px] flex-col',
        alignEnd ? 'items-end self-end' : 'items-start self-start',
      )}
    >
      {files}
    </div>
  )
}

function PendingAttachments({ part }: { part: TransferUploadPart }) {
  const actions = part.draftId ? attachmentDraftActions(part.draftId) : undefined

  return (
    <ul className="flex max-w-[480px] flex-col gap-1.5 self-end">
      {part.files.map((file, i) => {
        const index = file.draftIndex ?? i
        const pending = file.status === 'uploading' || file.status === 'pending'
        const failed = file.status === 'failed' || file.status === 'cancelled'
        const status =
          file.status === 'done'
            ? t('Ready')
            : file.status === 'confirming'
              ? t('Checking')
              : file.status === 'cancelled'
                ? t('Cancelled')
                : file.status === 'failed'
                  ? t('Upload failed')
                  : pending
                    ? t('Uploading…')
                    : t('Waiting')

        return (
          <li
            key={index}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-line-control px-3 py-2 text-xs"
          >
            <span className="break-all">{file.fileName}</span>
            <span role="status" className="text-tertiary">
              {status}
            </span>
            {pending && (
              <progress
                aria-label={file.fileName}
                className="h-2 w-16"
                max={100}
                value={file.progress}
              />
            )}
            {pending && actions && (
              <Button size="xs" variant="ghost" onClick={() => actions.cancel(index)}>
                {t('Cancel')}
              </Button>
            )}
            {failed && actions && (
              <>
                <Button size="xs" variant="ghost" onClick={() => actions.retry(index)}>
                  {t('Retry')}
                </Button>
                <Button size="xs" variant="ghost" onClick={() => actions.remove(index)}>
                  {t('Remove')}
                </Button>
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function UploadedFilesList({
  part,
  rows,
  failure,
  onRetry,
}: {
  part: TransferUploadPart
  rows: TransferUploadPart['files']
  failure?: TransferFailure | null
  onRetry?: () => void
}) {
  const uploading = part.status === 'uploading'
  const errored = part.status === 'error'

  useReportVisibleError(errored ? 'Agent attachment upload failed.' : null, 'agent_upload_failed')
  const entries = part.archiveEntryCount
  const listed = uploading ? rows.filter((file) => !file.previewUrl) : rows

  return (
    <>
      <UploadingPreviews files={uploading ? rows : []} />
      <div className="flex max-w-[480px] flex-wrap justify-end gap-1.5 self-end">
        {listed.map((f, i) => {
          const failed = errored || f.status === 'failed'
          const Icon = uploadIcon(uploading, failed, part.archive)

          return (
            <span
              key={`${f.fileName}:${String(i)}`}
              data-attachment=""
              className={clsx(
                'flex h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full border bg-surface px-3 text-[13px]',
                failed ? 'border-error/30 text-error' : 'border-line-control text-main',
              )}
            >
              <Icon
                className={clsx(
                  'h-3.5 w-3.5 flex-shrink-0',
                  uploading && 'animate-spin',
                  !failed && 'text-tertiary',
                )}
              />
              <span className="truncate">{f.fileName}</span>
              {failed ? (
                <span className="flex-shrink-0 text-[12px]">{t('Upload failed')}</span>
              ) : (
                part.archive &&
                entries != null && (
                  <span className="flex-shrink-0 text-[12px] text-tertiary">
                    · {entries === 1 ? t('1 file') : t('{n} files', { n: String(entries) })}
                  </span>
                )
              )}
              {!failed && failure && (
                <span className="flex-shrink-0 text-[12px] text-tertiary">
                  ·{' '}
                  {failure === 'gone' ? t('File expired — no longer available.') : t('Unavailable')}
                </span>
              )}
              {!failed && failure === 'error' && (
                <Button size="xs" variant="ghost" className="-mr-2 shrink-0" onClick={onRetry}>
                  {t('Retry')}
                </Button>
              )}
            </span>
          )
        })}
      </div>
    </>
  )
}

function uploadIcon(uploading: boolean, failed: boolean, archive?: boolean) {
  if (uploading) return Loader2
  if (failed) return CircleAlert

  return archive ? Folder : File
}
