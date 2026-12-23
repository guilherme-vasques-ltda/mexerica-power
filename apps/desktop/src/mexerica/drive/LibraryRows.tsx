// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  BookOpen,
  ChevronRight,
  Download,
  File,
  FileText,
  Folder,
  FolderOpen,
  LayoutTemplate,
  Trash2,
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { folderLabel, folderPath as botFolderPath, shortDate, size } from '../files/labels'

import { targetKey } from './library'

import type { DriveEntry } from './contract'
import type { browse, Location, scopeOptions } from './library'
import type { StoredFile } from '../files/contract'
import type { ReactNode } from 'react'

type Props = {
  rows: ReturnType<typeof browse>
  location: Location
  options: ReturnType<typeof scopeOptions>
  userId: string
  wiki: boolean
  onFolder: (name: string) => void
  onOpen: (id: string) => void
  onTemplate?: (doc: DriveEntry) => void
  downloading?: string
  onDownload?: (file: StoredFile) => void
  /** What each row ends with: its menu, or Restore in the trash. */
  folderActions?: (name: string) => ReactNode
  documentActions?: (doc: DriveEntry) => ReactNode
  fileActions?: (file: StoredFile) => ReactNode
}

export function LibraryRows({
  rows,
  location,
  options,
  userId,
  wiki,
  onFolder,
  onOpen,
  onTemplate,
  downloading,
  onDownload,
  folderActions,
  documentActions,
  fileActions,
}: Props) {
  const labels = new Map(options.map((option) => [option.value, option.label]))
  const botRoot = location.target?.scope === 'bot' && !location.folder

  function details(doc: DriveEntry) {
    const shared = doc.scope === 'personal' && doc.ownerId !== userId
    const scope = shared ? t('Shared with me') : labels.get(targetKey(doc))
    const version = wiki ? (doc.publishedVersion ?? doc.version) : doc.version

    return [scope, location.search && doc.folder, `v${version}`, shortDate(doc.updatedAt)]
      .filter(Boolean)
      .join(' · ')
  }

  return (
    <ul className="divide-y divide-line-control/60">
      {rows.folders.map((name) => (
        <li
          key={`dir:${name}`}
          className="flex items-center gap-2 rounded-lg pr-3 hover:bg-state-hover"
        >
          <button
            type="button"
            onClick={() => onFolder(name)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg py-3 pl-3 text-left focus-visible:ring-2 focus-visible:ring-line-focus focus-visible:ring-inset"
          >
            <Folder className="size-4 shrink-0 text-secondary" />
            <span className="flex-1 truncate font-medium">
              {botRoot ? folderLabel(name) : name}
            </span>
            <ChevronRight className="size-4 text-tertiary rtl:rotate-180" />
          </button>
          {folderActions?.(name)}
        </li>
      ))}
      {rows.docs.map((doc) => {
        const Icon = wiki ? BookOpen : FileText

        return (
          <li key={doc.id} className="flex items-center gap-2 rounded-lg px-3 hover:bg-state-hover">
            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg py-3 text-left focus-visible:ring-2 focus-visible:ring-line-focus focus-visible:ring-inset"
              onClick={() => onOpen(doc.id)}
            >
              <Icon className="size-4 shrink-0 text-secondary" />
              <span className="min-w-0">
                <span className="block truncate font-medium" title={doc.title}>
                  {doc.title}
                </span>
                <span className="block truncate text-xs text-tertiary">{details(doc)}</span>
              </span>
            </button>
            {!wiki && doc.publishedVersion && (
              <span className="text-xs text-secondary">{t('Published')}</span>
            )}
            {onTemplate && !wiki && !doc.archived && doc.template && (
              <Button size="xs" variant="secondary" onClick={() => onTemplate(doc)}>
                <LayoutTemplate className="size-3.5" />
                {t('Use template')}
              </Button>
            )}
            {documentActions?.(doc)}
          </li>
        )
      })}
      {rows.files.map((file) => {
        const details = (
          <>
            <File className="size-4 shrink-0 text-secondary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium" title={file.name}>
                {file.name}
              </span>
              <span className="block truncate text-xs text-tertiary">
                {size(file.size)} · {shortDate(file.updatedAt)}
                {location.category === 'trash' && ` · ${folderPath(file.folder, location)}`}
                {file.purgeAfter &&
                  ` · ${t('Deleted for good on {date}', { date: shortDate(file.purgeAfter) })}`}
                {file.state !== 'ready' && ` · ${t('Not available')}`}
              </span>
            </span>
          </>
        )

        return (
          <li
            key={`file:${file.id}`}
            className="flex items-center gap-2 rounded-lg pr-3 hover:bg-state-hover"
          >
            {onDownload ? (
              <button
                type="button"
                aria-label={t('Download {name}', { name: file.name })}
                disabled={file.state !== 'ready' || downloading !== undefined}
                aria-busy={downloading === file.id}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3 pl-3 text-left focus-visible:ring-2 focus-visible:ring-line-focus focus-visible:ring-inset enabled:cursor-pointer disabled:opacity-60"
                onClick={() => onDownload(file)}
              >
                {details}
                {downloading === file.id ? (
                  t('Downloading…')
                ) : (
                  <Download className="size-4 text-secondary" />
                )}
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3">{details}</div>
            )}
            {fileActions?.(file)}
          </li>
        )
      })}
    </ul>
  )
}

/** Where a trashed file was: "All folders" for the top of the place. */
function folderPath(folder: string, { target }: Location) {
  if (!folder) return t('All folders')

  return target?.scope === 'bot' ? botFolderPath(folder) : folder.split('/').join(' / ')
}

export function Empty({
  search,
  wiki,
  trash,
  children,
}: {
  search: string
  wiki: boolean
  trash?: boolean
  /** What the person can do from here. */
  children?: ReactNode
}) {
  const Icon = wiki ? BookOpen : trash ? Trash2 : FolderOpen
  const title = wiki
    ? t('No published pages yet')
    : trash
      ? t('The trash is empty')
      : t('Nothing in this folder')

  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16 text-center text-secondary">
      <Icon className="size-7 text-tertiary" strokeWidth={1.5} />
      {search ? t('No results') : title}
      {!search && children}
    </div>
  )
}
