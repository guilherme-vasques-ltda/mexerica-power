// What the row menus of the Drive do to a folder, a document or a file (MEP-1805).
import { parseAtlasError } from '../../api/errors.ts'
import { t } from '../../i18n/index.ts'

import { changeDocument, changeDrive, readDocument } from './client.ts'
import { validFolder } from './EditorDraft.ts'
import { canListFiles } from './library.ts'
import { placeErrorOf } from './place.ts'

import type { StoredFile } from '../files/contract'
import type { DriveEntry, DriveTarget } from './contract'

export type DriveItem =
  | { type: 'folder'; target: DriveTarget; path: string }
  | { type: 'document'; target: DriveTarget; doc: DriveEntry }
  | { type: 'file'; target: DriveTarget; file: StoredFile }

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)

export function itemName(item: DriveItem) {
  if (item.type === 'folder') return item.path.slice(item.path.lastIndexOf('/') + 1)

  return item.type === 'file' ? item.file.name : item.doc.title
}

export function itemFolder(item: DriveItem) {
  if (item.type === 'folder') return item.path.slice(0, Math.max(0, item.path.lastIndexOf('/')))

  return item.type === 'file' ? item.file.folder : item.doc.folder
}

/** One folder or file name; a document's title is free text. */
export function validName(name: string, title = false) {
  const value = name.trim().normalize('NFC')

  if (title) return value.length > 0 && value.length <= 160

  return value.length > 0 && !value.includes('/') && validFolder(value)
}

export function createFolder(teamId: string, target: DriveTarget, folder: string, name: string) {
  const path = join(folder, name.trim().normalize('NFC'))

  return changeDrive(teamId, { kind: 'createFolder', target, folder: path })
}

async function editDocument(
  teamId: string,
  { id }: DriveEntry,
  change: { title?: string; folder?: string },
) {
  const { version, title, folder, template, content } = await readDocument(teamId, id)

  await changeDocument(teamId, id, version, {
    action: 'edit',
    title,
    folder,
    template,
    content,
    ...change,
  })
}

export function renameItem(teamId: string, item: DriveItem, name: string) {
  const value = name.trim().normalize('NFC')
  const { target } = item

  if (item.type === 'document') return editDocument(teamId, item.doc, { title: value })
  if (item.type === 'file')
    return changeDrive(teamId, { kind: 'changeFile', target, id: item.file.id, name: value })

  return changeDrive(teamId, {
    kind: 'renameFolder',
    target,
    folder: item.path,
    to: join(itemFolder(item), value),
  })
}

export function canMoveTo(item: DriveItem, folder: string) {
  const { target } = item

  if (folder === itemFolder(item)) return false
  if (item.type === 'folder' && `${folder}/`.startsWith(`${item.path}/`)) return false
  if (target.scope !== 'bot' || item.type === 'document') return true

  return item.type === 'folder'
    ? /^(?:artifacts|gerados)(?:\/|$)/u.test(folder)
    : canListFiles({ target, folder, search: '', category: 'active' })
}

export function moveItem(teamId: string, item: DriveItem, folder: string) {
  const { target } = item

  if (item.type === 'document') return editDocument(teamId, item.doc, { folder })
  if (item.type === 'file')
    return changeDrive(teamId, { kind: 'changeFile', target, id: item.file.id, folder })

  return changeDrive(teamId, {
    kind: 'renameFolder',
    target,
    folder: item.path,
    to: join(folder, itemName(item)),
  })
}

export async function removeItem(teamId: string, item: DriveItem) {
  const { target } = item

  if (item.type === 'folder')
    return changeDrive(teamId, { kind: 'deleteFolder', target, folder: item.path })
  if (item.type === 'file')
    return changeDrive(teamId, { kind: 'trashFile', target, id: item.file.id })
  const { version, sequence } = await readDocument(teamId, item.doc.id)

  if (sequence === undefined) throw new Error('Unavailable document')
  await changeDocument(teamId, item.doc.id, version, {
    action: 'archive',
    expectedSequence: sequence,
  })
}

/** Why a change was refused, in a sentence; the caller adds its own for anything else. */
export function itemErrorOf(error: unknown) {
  switch (parseAtlasError(error).code) {
    case 'storage_folder_exists':
      return t('A folder with this name already exists here.')
    case 'drive_forbidden':
    case 'storage_read_only':
      return t('You do not have permission to change everything in here.')
    case 'drive_version_conflict':
      return t('Someone changed this at the same time. Try again.')
    case undefined:
    default:
      return placeErrorOf(error)
  }
}
