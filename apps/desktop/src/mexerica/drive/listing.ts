import names from '../../../../../packages/personal-areas/src/drive-folders.json' with { type: 'json' }
import { locale, t } from '../../i18n'
import { extension } from '../files/fileKind'
import { folderLabel, folderPath } from '../files/labels'

import { targetKey } from './library'

import type { DriveEntry } from './contract'
import type { browse, Location, scopeOptions } from './library'
import type { StoredFile } from '../files/contract'

export type Order = 'name' | 'reverse' | 'modified' | 'size'
export type View = 'grid' | 'list'

export type Row = {
  key: string
  name: string
  label: string
  kind: string
  folder: string
  place?: string
  bot?: boolean
  doc?: DriveEntry
  file?: StoredFile
  shared?: boolean
  wiki?: boolean
  locked?: boolean
}

// Old listings have no per-space record of which roots were seeded.
const initialNames = new Set(Object.values(names).flat())

export function lockedRoots(location: Location, lockedFolders?: string[]) {
  const locked = lockedFolders ? new Set(lockedFolders) : initialNames

  return (name: string) =>
    location.target?.scope === 'bot' || (!location.folder && locked.has(name))
}

export const itemCount = (count: number) =>
  count === 1 ? t('1 item') : t('{count} items', { count })
export const rowDate = (row: Row) => row.doc?.updatedAt ?? row.file?.updatedAt

export function pathLabel(row: Row) {
  const path = row.bot ? folderPath(row.folder) : row.folder.split('/').join(' / ')

  return [row.place, path].filter(Boolean).join(' / ') || t('All folders')
}

const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })

/** Folders stay ahead of the items. Only files have a byte size. */
function compare(a: Row, b: Row, order: Order) {
  const byName = collator.compare(a.label, b.label)

  switch (order) {
    case 'modified':
      return (rowDate(b) ?? '').localeCompare(rowDate(a) ?? '') || byName
    case 'size':
      return (b.file?.size ?? -1) - (a.file?.size ?? -1) || byName
    case 'reverse':
      return -byName
    case 'name':
      return byName
  }
}

export function libraryItems(
  rows: ReturnType<typeof browse>,
  location: Location,
  options: ReturnType<typeof scopeOptions>,
  userId: string,
  wiki: boolean,
  order?: Order,
  locked = lockedRoots(location),
) {
  const labels = new Map(options.map(({ value, label }) => [value, label]))
  const place = labels.get(targetKey(location.target))
  const bot = location.target?.scope === 'bot'
  const folders: Row[] = rows.folders.map((name) => ({
    key: 'dir:' + name,
    name,
    label: bot && !location.folder ? folderLabel(name) : name,
    place,
    bot,
    folder: location.folder,
    kind: t('Folder'),
    locked: locked(name),
  }))
  const items: Row[] = rows.docs.map((doc) => ({
    key: 'doc:' + doc.id,
    name: doc.title,
    label: doc.title,
    shared: doc.scope === 'personal' && doc.ownerId !== userId,
    place:
      doc.scope === 'personal' && doc.ownerId !== userId
        ? t('Shared with me')
        : labels.get(targetKey(doc)),
    folder: doc.folder,
    bot: doc.scope === 'bot',
    kind: t('Document'),
    doc,
    wiki,
  }))

  for (const file of rows.files) {
    const ext = extension(file.name)

    items.push({
      key: 'file:' + file.id,
      name: file.name,
      label: file.name,
      place,
      bot,
      folder: file.folder,
      kind: /^[a-z0-9]{1,10}$/u.test(ext) ? ext.toUpperCase() : t('File'),
      file,
    })
  }
  if (order) {
    folders.sort((a, b) => compare(a, b, order))
    items.sort((a, b) => compare(a, b, order))
  }

  return [...folders, ...items]
}
