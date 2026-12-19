import { AlertTriangle, ChevronLeft, ChevronRight, FolderOpen, Upload } from 'lucide-react'
import { useState } from 'react'

import { SummaryRow } from '../../components/agent/summary/ChatSummaryRows'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { DeletionCard } from './DeletionCard'
import { FileRow, FolderTabs } from './FileRows'
import { fileCount, folderPath, size } from './labels'
import { MoveDialog } from './MoveDialog'
import { SaveCopies } from './SaveCopies'
import { StoragePlace } from './StoragePlace'
import { StorageUsageBar } from './StorageUsageBar'
import {
  downloadBotFile,
  useBotDeletions,
  useBotFilesChange,
  useBotListing,
  useBotUpload,
  useBotUsage,
  useStorageCapabilities,
  useStorageQuota,
} from './use-bot-files'

import type { Place } from './FileRows'
import type { DeletionRequest, StoredFile } from './contract'

export { StorageUsageBar } from './StorageUsageBar'

/** Every file the person can still see, to name what a deletion request would lose. */
function useKnownFiles(teamId: string, bot: string, enabled: boolean): StoredFile[] {
  const lists = [
    useBotListing(teamId, bot, 'recebidos', enabled).data,
    useBotListing(teamId, bot, 'gerados', enabled).data,
    useBotListing(teamId, bot, 'whatsapp', enabled).data,
    useBotListing(teamId, bot, 'conversas', enabled).data,
    useBotListing(teamId, bot, 'backups', enabled).data,
    useBotListing(teamId, bot, 'exportacoes', enabled).data,
    useBotListing(teamId, bot, null, enabled).data,
  ]

  return lists.flatMap((list) => list?.files ?? [])
}

/** The whole "Files" screen of one Bot: usage, the Bot's requests, folders, files and trash. */
export function BotFilesView({
  teamId,
  bot,
  quota,
}: {
  teamId: string
  bot: string
  quota: boolean
}) {
  const [place, setPlace] = useState<Place>('recebidos')
  const [moving, setMoving] = useState<StoredFile | null>(null)
  const [deleting, setDeleting] = useState<StoredFile | null>(null)
  const [confirming, setConfirming] = useState<DeletionRequest | null>(null)
  const usage = useBotUsage(teamId, bot, true)
  const storageQuota = useStorageQuota(quota)
  const deletions = useBotDeletions(teamId, bot, true)
  const known = useKnownFiles(teamId, bot, deletions.length > 0)
  const listing = useBotListing(teamId, bot, place)
  const change = useBotFilesChange(teamId, bot)
  const upload = useBotUpload(teamId, bot)
  const capabilities = useStorageCapabilities()
  const inTrash = place === null
  const files = listing.data?.files ?? []
  const subfolders = listing.data?.folders ?? []
  const parent = place?.includes('/') ? place.slice(0, place.lastIndexOf('/')) : null

  return (
    <div className="space-y-4 px-4 py-3">
      <StorageUsageBar quota={quota ? storageQuota : null} usage={usage} />
      {capabilities.move && <StoragePlace teamId={teamId} />}
      {capabilities.backup && <SaveCopies teamId={teamId} bot={bot} onOpen={setPlace} />}
      {deletions.map((request) => (
        <DeletionCard
          key={request.id}
          request={request}
          known={known}
          pending={change.isPending}
          onConfirm={() => setConfirming(request)}
          onDecline={() => change.mutate({ kind: 'dismissDeletion', requestId: request.id })}
        />
      ))}
      <div className="flex items-start justify-between gap-2">
        <FolderTabs place={place} usage={usage} onPick={setPlace} />
        {place !== null && listing.data?.canWrite === true && (
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            disabled={upload.isPending}
            onClick={() => upload.mutate(place)}
          >
            <Upload className="size-3.5" strokeWidth={1.8} />
            {upload.isPending ? t('Uploading…') : t('Upload file')}
          </Button>
        )}
      </div>
      {inTrash && (
        <p className="text-[12px] text-secondary">
          {t('Files in the trash still take up space. Restore them or delete them for good.')}
        </p>
      )}
      {parent !== null && place !== null && (
        <div className="flex items-center gap-2 text-[13px] text-main">
          <Button size="xs" variant="ghost" onClick={() => setPlace(parent)}>
            <ChevronLeft className="size-3.5" strokeWidth={1.8} />
            {t('Back')}
          </Button>
          <span className="truncate">{folderPath(place)}</span>
        </div>
      )}
      <ul className="divide-y divide-line-control" aria-label={t('Files')}>
        {!inTrash &&
          subfolders.map((name) => (
            <li key={name}>
              <button
                type="button"
                className="flex w-full items-center gap-2 py-1.5 text-left text-[13px] text-main hover:bg-state-hover"
                onClick={() => setPlace(`${place}/${name}`)}
              >
                <FolderOpen className="size-3.5 text-tertiary" strokeWidth={1.8} />
                <span className="flex-1 truncate">{name}</span>
                <ChevronRight className="size-3.5 text-tertiary" strokeWidth={1.8} />
              </button>
            </li>
          ))}
        {files.map((file) => (
          <FileRow
            key={file.id}
            file={file}
            inTrash={inTrash}
            canWrite={listing.data?.canWrite === true}
            onDownload={() => downloadBotFile(teamId, bot, file.id, file.name)}
            onMove={() => setMoving(file)}
            onTrash={() => change.mutate({ kind: 'trash', fileId: file.id })}
            onRestore={() => change.mutate({ kind: 'restore', fileId: file.id })}
            onDelete={() => setDeleting(file)}
          />
        ))}
      </ul>
      {listing.data && files.length === 0 && subfolders.length === 0 && (
        <p className="text-[13px] text-tertiary">
          {inTrash ? t('The trash is empty') : t('Nothing in this folder')}
        </p>
      )}
      {!listing.data && listing.isPending && (
        <p className="text-[13px] text-tertiary">{t('Loading…')}</p>
      )}
      <MoveDialog
        file={moving}
        onClose={() => setMoving(null)}
        onSave={(move) => {
          if (moving && (move.name !== undefined || move.folder !== undefined))
            change.mutate({ kind: 'move', fileId: moving.id, ...move })
        }}
      />
      <AppAlertDialog
        open={deleting !== null}
        destructive
        title={t('Delete “{name}” for good?', { name: deleting?.name ?? '' })}
        description={`${t(
          'This cannot be undone. The file is deleted for good and cannot be recovered.',
        )} ${t('If these files are in a bucket of your own, older versions and copies left there stay with whoever owns that bucket.')}`}
        confirmLabel={t('Delete for good')}
        onConfirm={async () => {
          if (deleting) await change.mutateAsync({ kind: 'delete', fileId: deleting.id })
        }}
        onClose={() => setDeleting(null)}
      />
      <AppAlertDialog
        open={confirming !== null}
        destructive
        title={t('Delete these files for good?')}
        description={`${t(
          'This cannot be undone. {files} ({size}) will be deleted for good and cannot be recovered.',
          {
            files: fileCount(confirming?.fileIds.length ?? 0),
            size: size(confirming?.bytes ?? 0),
          },
        )} ${t('If these files are in a bucket of your own, older versions and copies left there stay with whoever owns that bucket.')}`}
        confirmLabel={t('Delete for good')}
        onConfirm={async () => {
          if (confirming)
            await change.mutateAsync({ kind: 'confirmDeletion', requestId: confirming.id })
        }}
        onClose={() => setConfirming(null)}
      />
    </div>
  )
}

/**
 * The Bot panel's "Files" entry, for the Bot's owner only and only on a server that announces
 * bot files: an old server, or someone else's Bot, shows nothing.
 */
export function BotFilesSection({
  teamId,
  bot,
  owned,
}: {
  teamId: string
  bot: string
  owned: boolean
}) {
  const capabilities = useStorageCapabilities()
  const shown = owned && capabilities.botStorage
  const usage = useBotUsage(teamId, bot, shown)
  const deletions = useBotDeletions(teamId, bot, shown)
  const [open, setOpen] = useState(false)

  if (!shown) return null

  return (
    <SummarySection title={t('Files')}>
      <SummaryRow
        icon={<FolderOpen className="size-3.5" strokeWidth={1.8} />}
        label={t('Files')}
        note={usage ? size(usage.bytes) : undefined}
        onClick={() => setOpen(true)}
      />
      {deletions.length > 0 && (
        <SummaryRow
          icon={<AlertTriangle className="size-3.5 text-warning" strokeWidth={1.8} />}
          label={t('The Bot asks to delete files for good')}
          note={deletions.length}
          onClick={() => setOpen(true)}
        />
      )}
      <Modal open={open} title={t('Files')} width={640} fillHeight onClose={() => setOpen(false)}>
        {open && <BotFilesView teamId={teamId} bot={bot} quota={capabilities.quota} />}
      </Modal>
    </SummarySection>
  )
}
