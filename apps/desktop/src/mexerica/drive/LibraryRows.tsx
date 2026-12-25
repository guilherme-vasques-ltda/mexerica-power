// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { BookOpen, FolderOpen, Info, LayoutTemplate, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { DriveDetails } from './DriveDetails'
import { ColumnTitles, DriveCells } from './DriveCells'
import { libraryItems } from './listing'

import type { Order, Row, View } from './listing'
import type { DriveChoice, DriveEntry } from './contract'
import type { browse, Location, scopeOptions } from './library'
import type { StoredFile } from '../files/contract'
import type { ReactNode } from 'react'

type Props = {
  rows: ReturnType<typeof browse>
  location: Location
  options: ReturnType<typeof scopeOptions>
  userId: string
  wiki: boolean
  display?: {
    view: View
    order: Order
    teamId: string
    entries: DriveEntry[]
    users: DriveChoice[]
  }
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

export function LibraryRows(props: Props) {
  const {
    rows,
    location,
    options,
    userId,
    wiki,
    display,
    downloading,
    onDownload,
    onOpen,
    onFolder,
  } = props
  const [selected, select] = useState<string>()
  const trigger = useRef<HTMLButtonElement>(null)
  const items = libraryItems(rows, location, options, userId, wiki, display?.order)
  const current = items.find((row) => row.key === selected)
  const grid = display?.view === 'grid'
  const columns = display?.view === 'list'
  const trash = location.category === 'trash'
  const foldersOnly = !rows.docs.length && !rows.files.length

  function open(row: Row) {
    const { file, doc } = row

    if (file) return onDownload && file.state === 'ready' ? () => onDownload(file) : undefined
    if (doc) return () => onOpen(doc.id)

    return () => onFolder(row.name)
  }

  function close() {
    select(undefined)
    trigger.current?.focus()
  }

  return (
    <div
      className="flex min-w-0 flex-col gap-4 @3xl:flex-row"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && current && !event.defaultPrevented) {
          event.stopPropagation()
          close()
        }
      }}
    >
      <div className="@container/rows min-w-0 flex-1">
        {columns && <ColumnTitles foldersOnly={foldersOnly} trash={trash} />}
        <ul
          className={
            grid
              ? 'grid grid-cols-1 gap-4 @[340px]/rows:grid-cols-2 @[660px]/rows:grid-cols-3'
              : 'space-y-0.5'
          }
        >
          {items.map((row) => {
            const { file, doc, label } = row
            const active = current === row
            const click = open(row)
            const busy = !!file && downloading !== undefined
            const downloadingThis = !!file && downloading === file.id
            const download = !!file && !!onDownload
            const actions = file
              ? props.fileActions?.(file)
              : doc
                ? props.documentActions?.(doc)
                : props.folderActions?.(row.name)
            const main = (
              <DriveCells
                row={row}
                location={location}
                view={display?.view}
                foldersOnly={foldersOnly}
                download={download}
                downloading={downloadingThis}
              />
            )
            const itemClass = clsx(
              'relative flex min-w-0 text-start',
              grid ? 'w-full flex-col' : 'min-h-12 flex-1 items-center gap-3 py-2 ps-3',
            )
            const template = doc && props.onTemplate && !wiki && !doc.archived && doc.template

            return (
              <li
                key={row.key}
                data-current={active || undefined}
                className={clsx(
                  'group relative min-w-0 rounded-xl',
                  grid ? 'pb-2' : 'flex flex-wrap items-center gap-x-3 pe-3 hover:bg-state-hover',
                  active && 'bg-state-selected',
                )}
              >
                {click || download ? (
                  <button
                    type="button"
                    className={clsx(
                      itemClass,
                      'rounded-xl focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus enabled:cursor-pointer disabled:opacity-60',
                    )}
                    aria-label={download ? t('Download {name}', { name: label }) : undefined}
                    aria-busy={download ? downloadingThis : undefined}
                    disabled={busy || !click}
                    onClick={click}
                  >
                    {main}
                  </button>
                ) : (
                  <div className={itemClass}>{main}</div>
                )}
                <div
                  className={clsx(
                    'flex shrink-0 items-center justify-end gap-0.5',
                    grid && 'absolute end-1 top-1',
                    grid && !trash && '@[460px]/rows:top-[136px]',
                    columns && (trash ? 'w-32' : 'w-[68px]'),
                  )}
                >
                  {display && (
                    <IconButton
                      label={t('Details of {name}', { name: label })}
                      icon={<Info />}
                      aria-expanded={active}
                      className="aria-expanded:text-link"
                      onClick={(event) => {
                        trigger.current = event.currentTarget
                        select(active ? undefined : row.key)
                      }}
                    />
                  )}
                  {actions}
                </div>
                {template && (
                  <div className={clsx(display && 'w-full', columns && 'ps-12 pb-2')}>
                    <Button
                      className={clsx('max-w-full', grid ? 'ms-2 mt-2' : 'ms-auto')}
                      size="xs"
                      variant="secondary"
                      onClick={() => props.onTemplate?.(doc)}
                    >
                      <LayoutTemplate className="size-3.5" />
                      {t('Use template')}
                    </Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      {current && display && (
        <DriveDetails
          row={current}
          userId={userId}
          teamId={display.teamId}
          location={location}
          entries={display.entries}
          users={display.users}
          onClose={close}
          onOpen={open(current)}
          busy={!!current.file && downloading !== undefined}
        />
      )}
    </div>
  )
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
