// Folders of a Drive space (MEP-1805). A folder used to exist only while something was in it; the
// space now also keeps the ones a person made. Files and documents keep naming their folder, so an
// older app reads the same lists, and every change here follows the rights each of them already has.
import { withTransaction } from '@/lib/db'

import { BotStorageError } from '../bot-storage/errors'
import { ensureSpace } from '../bot-storage/files'
import { storageFiles, storageSpaces } from '../bot-storage/store'
import { trashFile } from '../bot-storage/trash'

import { actorFor, denied, permissions } from './access'
import { dropFolderLinks, dropItemLinks, renameFolderLinks } from './public-link-store'
import { documents, readContent } from './storage'

import type { SpaceAccess } from '../bot-storage/access'
import type { BotStorageContext } from '../bot-storage/files'
import type { StorageSpace } from '../bot-storage/types'
import type { DriveInput, DriveScope } from './contract'
import type { DocumentRow } from './storage'
import type { ClientSession, Filter } from 'mongodb'

const MAX_FOLDERS = 2000
/** The longest folder a document accepts. */
const MAX_DOCUMENT_FOLDER = 256

export const folderSubtree = (folder: string) =>
  new RegExp(`^${folder.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?:/|$)`, 'u')

/** The documents of the space a person browses together with its files. */
export function documentsIn(space: StorageSpace, folder?: string): Filter<DocumentRow> {
  const scope = space.kind as DriveScope

  return {
    teamId: space.teamId,
    scope,
    archived: false,
    ...(scope === 'personal' ? { ownerId: space.ref } : {}),
    ...(scope === 'bot' || scope === 'group' ? { ref: space.ref } : {}),
    ...(folder === undefined ? {} : { 'head.folder': folderSubtree(folder) }),
  }
}

/** Makes the folder, or finds it already there: two people making it at once keep a single one. */
export async function createFolder(space: StorageSpace, folder: string, session?: ClientSession) {
  const { modifiedCount } = await storageSpaces().updateOne(
    {
      _id: space._id,
      folders: { $ne: folder },
      [`folders.${MAX_FOLDERS - 1}`]: { $exists: false },
    },
    { $addToSet: { folders: folder } },
    { session },
  )

  if (modifiedCount) return { folder, created: true }
  if (
    await storageSpaces().findOne(
      { _id: space._id, folders: folder },
      { projection: { _id: 1 }, session },
    )
  )
    return { folder, created: false }
  throw new BotStorageError(409, 'storage_folder_limit', 'Too many folders in this space')
}

/** What leaves a folder never takes the folder with it. The top and a full space need nothing. */
export async function keepFolder(space: StorageSpace, folder: string) {
  if (folder) await createFolder(space, folder).catch(() => undefined)
}

/** The same for a document, whose folder is in the space of its audience. */
export async function keepDocumentFolder(row: DocumentRow, payerUserId: string, folder: string) {
  if (!folder) return
  const { teamId, scope } = row
  const ref = scope === 'personal' ? row.ownerId : scope === 'team' ? teamId : (row.ref ?? '')

  // The document is already saved, so nothing here fails it. A space that exists keeps its payer.
  try {
    const space =
      (await storageSpaces().findOne({ teamId, kind: scope, ref })) ??
      (await ensureSpace({ teamId, kind: scope, ref, payerUserId }))

    await keepFolder(space, folder)
  } catch {
    // The folder is only missing while empty; the next document or file in it brings it back.
  }
}

/** The folder's documents, once the person may do `right` to every one of them. */
export async function allowedDocuments(
  { space, userId }: SpaceAccess,
  folder: string,
  right: 'canEdit' | 'canManage',
) {
  const rows = await documents()
    .find(documentsIn(space, folder), { projection: { history: 0, comments: 0 } })
    .toArray()

  if (!rows.length) return []
  const check = permissions(await actorFor(space.teamId, userId))

  for (const row of rows) if (!(await check(row))?.[right]) return denied()

  return rows
}

function noFolder(): never {
  throw new BotStorageError(404, 'not_found', 'Folder not found')
}

export async function folderExists(space: StorageSpace, folder: string) {
  const found = await Promise.all([
    storageSpaces().findOne({ _id: space._id, folders: folderSubtree(folder) }),
    storageFiles().findOne({ spaceId: space._id, folder: folderSubtree(folder) }),
    documents().findOne(documentsIn(space, folder)),
  ])

  return found.some(Boolean)
}

/** Renames or moves a folder with everything in it; the files in the trash follow it too. */
export async function renameFolder(access: SpaceAccess, from: string, to: string) {
  if (from === to) return { folder: to }
  const { space } = access

  if (to.startsWith(`${from}/`))
    throw new BotStorageError(400, 'storage_invalid_folder', 'A folder cannot go inside itself')
  if (!(await folderExists(space, from))) return noFolder()
  if (await folderExists(space, to))
    throw new BotStorageError(
      409,
      'storage_folder_exists',
      'A folder with this name already exists',
    )
  const rows = await allowedDocuments(access, from, 'canEdit')
  const files = { spaceId: space._id, folder: folderSubtree(from) }
  const paths = [
    ...((await storageSpaces().findOne({ _id: space._id }))?.folders ?? []),
    ...(await storageFiles().distinct('folder', files)),
  ].filter((path) => folderSubtree(from).test(path))
  const next = (path: string) => to + path.slice(from.length)

  if (
    paths.some((path) => access.folder(next(path)) === null) ||
    rows.some(({ head }) => {
      const folder = next(head.folder)

      return folder.length > MAX_DOCUMENT_FOLDER || access.folder(folder) === null
    })
  )
    throw new BotStorageError(400, 'storage_invalid_folder', 'Invalid folder')
  const renamed = (field: string) => ({
    $concat: [
      { $literal: to },
      { $substrCP: [field, Array.from(from).length, { $strLenCP: field }] },
    ],
  })

  await withTransaction(async (session) => {
    const current = await storageSpaces().findOne({ _id: space._id }, { session })
    const folders = (current?.folders ?? []).map((path) =>
      folderSubtree(from).test(path) ? next(path) : path,
    )

    await storageSpaces().updateOne(
      { _id: space._id },
      { $set: { folders: [...new Set([...folders, to])] } },
      { session },
    )
    await storageFiles().updateMany(files, [{ $set: { folder: renamed('$folder') } }], { session })
    await renameFolderLinks(space._id, folderSubtree(from), next, session)
    // The sequence fences an edit already on its way, which would bring the old folder back.
    await documents().updateMany(
      { ...documentsIn(space, from), _id: { $in: rows.map((row) => row._id) } },
      [
        {
          $set: {
            'head.folder': renamed('$head.folder'),
            'head.formerFolders': {
              $setUnion: [{ $ifNull: ['$head.formerFolders', []] }, ['$head.folder']],
            },
            sequence: { $add: ['$sequence', 1] },
          },
        },
      ],
      { session },
    )
  })

  return { folder: to }
}

/**
 * Deletes a folder without losing anything: its files go to the trash and its documents are
 * archived, both of which the person can restore. Anything the person may not remove refuses all.
 */
export async function deleteFolder(ctx: BotStorageContext, access: SpaceAccess, folder: string) {
  const { space } = access

  if (!(await folderExists(space, folder))) return noFolder()
  const rows = await allowedDocuments(access, folder, 'canManage')
  const files = await storageFiles()
    .find({
      spaceId: space._id,
      folder: folderSubtree(folder),
      trashedAt: { $exists: false },
      state: { $in: ['ready', 'unavailable'] },
    })
    .toArray()

  for (const file of files) await trashFile(ctx, file)
  await documents().updateMany(
    { ...documentsIn(space, folder), _id: { $in: rows.map((row) => row._id) } },
    {
      $set: { archived: true },
      $unset: { published: '', publicationId: '' },
      $inc: { sequence: 1 },
    },
  )
  await dropItemLinks(
    'document',
    rows.map((row) => row._id),
  )
  await dropFolderLinks(space._id, folderSubtree(folder))
  await storageSpaces().updateOne({ _id: space._id }, { $pull: { folders: folderSubtree(folder) } })

  return { files: files.length, documents: rows.length }
}

/**
 * An editor opened before a folder was renamed still names the old one. Its save stays in the
 * renamed folder; a change of nothing but the folder is a person moving the document (MEP-1825).
 * The saved revision keeps the old names: what was typed meanwhile still carries one.
 */
export async function savedBeforeRename(
  ctx: BotStorageContext,
  { teamId, head }: DocumentRow,
  change: Omit<DriveInput, 'scope' | 'ref'>,
) {
  if (change.folder === head.folder || !head.formerFolders?.includes(change.folder)) return false

  return (
    change.title !== head.title ||
    change.template !== head.template ||
    change.content !== (await readContent(ctx, teamId, head))
  )
}

/** The top folders that documents of the space are in. */
export async function documentFolders(space: StorageSpace) {
  const paths = await documents().distinct('head.folder', documentsIn(space))

  return [...new Set(paths.map((path) => path.split('/')[0] ?? ''))].filter(Boolean)
}
