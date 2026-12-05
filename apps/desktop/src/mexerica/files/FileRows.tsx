import { Download, Folder, Pencil, RotateCcw, Trash2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { BOT_FOLDERS } from './contract'
import { folderLabel, folderPath, shortDate, size } from './labels'

import type { SpaceUsage, StoredFile } from './contract'

export function FileRow({
  file,
  inTrash,
  canWrite,
  onDownload,
  onMove,
  onTrash,
  onRestore,
  onDelete,
}: {
  file: StoredFile
  inTrash: boolean
  canWrite: boolean
  onDownload: () => void
  onMove: () => void
  onTrash: () => void
  onRestore: () => void
  onDelete: () => void
}) {
  const ready = file.state === 'ready'

  return (
    <li className="flex min-w-0 items-center gap-3 py-1.5 text-[13px]" data-testid="file-row">
      <div className="min-w-0 flex-1">
        <p className="truncate text-main" title={file.name}>
          {file.name}
        </p>
        <p className="truncate text-[12px] text-tertiary">
          {size(file.size)} · {shortDate(file.createdAt)}
          {inTrash && ` · ${folderPath(file.folder)}`}
          {inTrash &&
            file.purgeAfter &&
            ` · ${t('Deleted for good on {date}', { date: shortDate(file.purgeAfter) })}`}
          {!ready && ` · ${t('Not available')}`}
        </p>
      </div>
      {!inTrash && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('Download {name}', { name: file.name })}
          title={t('Download')}
          disabled={!ready}
          onClick={onDownload}
        >
          <Download className="size-3.5" strokeWidth={1.8} />
        </Button>
      )}
      {canWrite && !inTrash && (
        <>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('Rename or move {name}', { name: file.name })}
            title={t('Rename or move')}
            onClick={onMove}
          >
            <Pencil className="size-3.5" strokeWidth={1.8} />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('Move {name} to the trash', { name: file.name })}
            title={t('Move to the trash')}
            onClick={onTrash}
          >
            <Trash2 className="size-3.5" strokeWidth={1.8} />
          </Button>
        </>
      )}
      {canWrite && inTrash && (
        <>
          <Button size="sm" variant="secondary" onClick={onRestore}>
            <RotateCcw className="size-3.5" strokeWidth={1.8} />
            {t('Restore')}
          </Button>
          <Button size="sm" variant="destructive" onClick={onDelete}>
            {t('Delete for good')}
          </Button>
        </>
      )}
    </li>
  )
}

/** Where the person is: a folder of the Bot (null being the trash). */
export type Place = string | null

export function FolderTabs({
  place,
  usage,
  onPick,
}: {
  place: Place
  usage: SpaceUsage | undefined
  onPick: (place: Place) => void
}) {
  const root = place === null ? null : (place.split('/')[0] ?? '')
  const tab = (key: Place, label: string, bytes: number | undefined) => (
    <Button
      key={key ?? 'trash'}
      size="xs"
      variant={root === key ? 'neutral' : 'ghost'}
      aria-pressed={root === key}
      onClick={() => onPick(key)}
    >
      {key === null ? (
        <Trash2 className="size-3.5" strokeWidth={1.8} />
      ) : (
        <Folder className="size-3.5" strokeWidth={1.8} />
      )}
      {label}
      {bytes !== undefined && <span className="text-tertiary">{size(bytes)}</span>}
    </Button>
  )

  return (
    <div className="flex flex-wrap gap-1" role="toolbar" aria-label={t('Folders')}>
      {BOT_FOLDERS.map((folder) =>
        tab(folder, folderLabel(folder), usage?.folders[folder]?.bytes ?? 0),
      )}
      {tab(null, t('Trash'), usage?.trash.bytes ?? 0)}
    </div>
  )
}
