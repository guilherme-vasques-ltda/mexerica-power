import clsx from 'clsx'
import { Download, Globe, LoaderCircle } from 'lucide-react'

import { t } from '../../i18n'
import { shortDate, size } from '../files/labels'

import { DriveIcon } from './DriveIcon'
import { pathLabel, rowDate } from './listing'

import type { Location } from './library'
import type { Row, View } from './listing'

type Props = {
  row: Row
  view?: View
  location: Location
  foldersOnly: boolean
  download: boolean
  downloading: boolean
}

export function ColumnTitles({ foldersOnly, trash }: { foldersOnly: boolean; trash: boolean }) {
  return (
    <div
      aria-hidden
      className="flex items-center gap-3 rounded-lg bg-surface-panel px-3 py-2 text-xs font-medium text-tertiary"
    >
      <span className="min-w-0 flex-1">{t('Name')}</span>
      <span className="hidden w-24 @2xl/rows:block">{t('Type')}</span>
      {foldersOnly ? (
        <span className="hidden w-40 @xl/rows:block">{t('Location')}</span>
      ) : (
        <>
          <span className="hidden w-32 @xl/rows:block">{t('Last modified')}</span>
          <span className="hidden w-20 text-end @xl/rows:block">{t('Size')}</span>
        </>
      )}
      <span className={trash ? 'w-[156px]' : 'w-24'} />
    </div>
  )
}

function rowNote(row: Row, location: Location, drive: boolean) {
  const { doc, file, wiki } = row

  if (doc) {
    const version = wiki ? (doc.publishedVersion ?? doc.version) : doc.version
    const place = location.search && doc.folder ? pathLabel(row) : row.place

    return [
      (!drive || location.search || row.shared) && place,
      `v${version}`,
      !wiki && doc.publishedVersion && t('Published'),
      !drive && shortDate(doc.updatedAt),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (file)
    return [
      location.category === 'trash' && pathLabel(row),
      file.purgeAfter && t('Deleted for good on {date}', { date: shortDate(file.purgeAfter) }),
      file.state !== 'ready' && t('Not available'),
    ]
      .filter(Boolean)
      .join(' · ')

  return ''
}

export function DriveCells({ row, location, view, foldersOnly, download, downloading }: Props) {
  const grid = view === 'grid'
  const date = rowDate(row)
  const note = rowNote(row, location, Boolean(view))
  const bytes = row.file && size(row.file.size)
  const info = [bytes, date && shortDate(date)].filter(Boolean).join(' · ')

  return (
    <>
      <span
        className={clsx(
          'flex shrink-0 items-center justify-center',
          grid &&
            'h-32 w-full rounded-xl bg-surface-canvas group-hover:bg-surface-sunken group-data-[current]:bg-transparent',
        )}
      >
        <DriveIcon row={row} large={grid} />
      </span>
      <span className={clsx('min-w-0 flex-1', grid && 'block w-full px-2 pt-3')}>
        <span
          className={clsx(
            'flex items-center gap-1.5 text-sm font-semibold',
            grid && location.category !== 'trash' && '@[460px]/rows:pe-16',
          )}
          title={row.label}
        >
          <span className="truncate">{row.label}</span>
          {row.isPublic && (
            <Globe
              role="img"
              aria-label={t('Public link')}
              className="size-3.5 shrink-0 text-tertiary"
            />
          )}
        </span>
        {note && (
          <span className="block truncate text-xs text-tertiary" title={note}>
            {note}
          </span>
        )}
        {view && info && (
          <span
            className={clsx('block truncate text-xs text-tertiary', !grid && '@xl/rows:hidden')}
          >
            {info}
          </span>
        )}
      </span>
      {view === 'list' && (
        <>
          <span className="hidden w-24 truncate text-secondary @2xl/rows:block">{row.kind}</span>
          {foldersOnly ? (
            <span className="hidden w-40 truncate text-secondary @xl/rows:block">{row.place}</span>
          ) : (
            <>
              <span className="hidden w-32 text-secondary @xl/rows:block">
                {date && shortDate(date)}
              </span>
              <span className="hidden w-20 text-end text-secondary @xl/rows:block">{bytes}</span>
            </>
          )}
        </>
      )}
      {(view === 'list' || download) && (
        <span
          className={clsx(
            'size-4 shrink-0 text-tertiary',
            grid &&
              'absolute start-3 top-3 group-hover:hidden group-focus-within:hidden group-data-[selecting]:hidden',
          )}
        >
          {download &&
            (downloading ? (
              <LoaderCircle className="size-4 motion-safe:animate-spin" />
            ) : (
              <Download className="size-4" />
            ))}
        </span>
      )}
    </>
  )
}
