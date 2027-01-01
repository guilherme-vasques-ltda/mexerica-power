import { Download, FolderOpen, X } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { CapyOrigin } from '../bot-bridge/PersonalCapyOrigin'
import { shortDate, size } from '../files/labels'

import { DriveIcon } from './DriveIcon'
import { browse } from './library'
import { itemCount, libraryItems, pathLabel, rowDate } from './listing'
import { useDriveFiles } from './useDriveLibrary'

import type { DriveChoice, DriveEntry } from './contract'
import type { Location } from './library'
import type { Row } from './listing'
import type { DriveMoves } from './useDriveMoves'

type Props = {
  destination?: DriveMoves['destination']
  row: Row
  teamId: string
  userId: string
  location: Location
  entries: DriveEntry[]
  users: DriveChoice[]
  onClose: () => void
  onOpen?: () => void
  busy?: boolean
}

function FolderPreview({ row, teamId, userId, location, entries }: Props) {
  const folder = row.folder ? `${row.folder}/${row.name}` : row.name
  const inside = { ...location, folder, search: '' }
  const { files, showFiles } = useDriveFiles({
    teamId,
    userId,
    page: 'team.drive',
    location: inside,
    rail: true,
  })

  if (showFiles && files.isPending) return <p role="status">{t('Loading…')}</p>
  if (showFiles && files.isError)
    return (
      <div role="alert">
        {t('Some items could not be loaded.')}
        <Button variant="ghost" size="sm" onClick={() => void files.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )
  const rows = browse(entries, showFiles ? files.data : undefined, inside, 'team.drive')
  const items = libraryItems(rows, inside, [], userId, false, 'name')
  const more = items.length - 4

  if (!items.length) return <p className="text-tertiary">{t('Nothing in this folder')}</p>

  return (
    <div>
      <div className="mb-2 flex flex-wrap justify-between gap-2">
        <h3 className="font-semibold">{t('Content')}</h3>
        <span className="text-tertiary">{itemCount(items.length)}</span>
      </div>
      <ul>
        {items.slice(0, 4).map((item) => (
          <li key={item.key} className="flex items-center gap-2 py-1">
            <DriveIcon row={item} />
            <span className="truncate" title={item.label}>
              {item.label}
            </span>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p className="mt-2 text-xs text-tertiary">{t('and {count} more', { count: more })}</p>
      )}
    </div>
  )
}

export function DriveDetails(props: Props) {
  const { row, onClose, onOpen, busy } = props
  const { doc, file } = row
  const path = row.folder ? `${row.folder}/${row.name}` : row.name
  const updated = rowDate(row)
  const owner =
    doc &&
    (doc.ownerId === props.userId
      ? t('You')
      : props.users.find((user) => user.id === doc.ownerId)?.name)
  const panel = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    panel.current?.focus()
  }, [row.key])

  const fields: [string, string | undefined | false][] = [
    [t('Type'), row.kind],
    [t('Location'), pathLabel(row)],
    [t('Owner'), owner],
    [t('Size'), file && size(file.size)],
    [t('Version'), doc && String(doc.version)],
    [t('Access'), doc && (doc.canEdit ? t('Editor') : t('Read only'))],
    // A file saved from a Captain says when with the rest of its origin.
    [t('Created'), file && !file.capy && shortDate(file.createdAt)],
    [t('Last modified'), updated && shortDate(updated)],
    [t('Status'), file && file.state !== 'ready' && t('Not available')],
  ]

  return (
    <aside
      ref={panel}
      {...(!file && !doc && props.destination?.(path))}
      tabIndex={-1}
      aria-label={t('Details of {name}', { name: row.label })}
      className="data-[drop-target]:ring-2 data-[drop-target]:ring-line-focus order-first flex w-full min-w-0 flex-col gap-4 self-start outline-none rounded-xl bg-surface-panel p-4 focus-visible:ring-2 focus-visible:ring-line-focus @3xl:sticky @3xl:top-3 @3xl:order-last @3xl:w-72 @3xl:shrink-0"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">{t('Details')}</h2>
        <IconButton label={t('Close details')} icon={<X />} onClick={onClose} />
      </div>
      <div className="flex flex-col items-center gap-2">
        <DriveIcon row={row} large />
        <h3 className="max-w-full text-center text-[15px] font-semibold [overflow-wrap:anywhere]">
          {row.label}
        </h3>
      </div>
      <dl className="space-y-3">
        {fields.map(([name, value]) =>
          value ? (
            <div key={name} className="flex justify-between gap-3">
              <dt className="text-tertiary">{name}</dt>
              <dd className="text-end font-medium [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {file?.capy && <CapyOrigin teamId={props.teamId} file={file} />}
      {!file && !doc && <FolderPreview {...props} />}
      {onOpen && (
        <Button variant="secondary" size="sm" disabled={busy} onClick={onOpen}>
          {file ? <Download className="size-4" /> : !doc && <FolderOpen className="size-4" />}
          {file ? t('Download') : doc ? t('Open') : t('Open folder')}
        </Button>
      )}
    </aside>
  )
}
