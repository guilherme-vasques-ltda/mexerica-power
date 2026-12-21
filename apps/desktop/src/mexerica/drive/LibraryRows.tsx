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
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { folderLabel, shortDate, size } from '../files/labels'

import { targetKey } from './library'

import type { DriveEntry } from './contract'
import type { browse, Location, scopeOptions } from './library'
import type { StoredFile } from '../files/contract'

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
        <li key={`dir:${name}`}>
          <button
            type="button"
            onClick={() => onFolder(name)}
            className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus focus-visible:ring-inset"
          >
            <Folder className="size-4 shrink-0 text-secondary" />
            <span className="flex-1 truncate font-medium">
              {botRoot ? folderLabel(name) : name}
            </span>
            <ChevronRight className="size-4 text-tertiary" />
          </button>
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
                {file.state !== 'ready' && ` · ${t('Not available')}`}
              </span>
            </span>
          </>
        )

        return (
          <li key={`file:${file.id}`}>
            {onDownload ? (
              <button
                type="button"
                aria-label={t('Download {name}', { name: file.name })}
                disabled={file.state !== 'ready' || downloading !== undefined}
                aria-busy={downloading === file.id}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left focus-visible:ring-2 focus-visible:ring-line-focus focus-visible:ring-inset enabled:cursor-pointer enabled:hover:bg-state-hover disabled:opacity-60"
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
              <div className="flex items-center gap-3 px-3 py-3">{details}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function Empty({ search, wiki }: { search: string; wiki: boolean }) {
  const Icon = wiki ? BookOpen : FolderOpen
  const title = wiki ? t('No published pages yet') : t('Nothing in this folder')

  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16 text-center text-secondary">
      <Icon className="size-7 text-tertiary" strokeWidth={1.5} />
      {search ? t('No results') : title}
    </div>
  )
}
