import { randomBytes, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import type { ClientSession } from 'mongodb'

export type PublicLinkKind = 'file' | 'document' | 'folder'

/** One public address of a file, a document or a folder. Without its row, the address opens nothing. */
export type PublicLink = {
  _id: string
  /** The secret part of the address. */
  token: string
  teamId: string
  spaceId: string
  kind: PublicLinkKind
  /** The id of the file or document, or the path of the folder. */
  item: string
  createdBy: string
  createdAt: Date
}

export const publicLinks = () => db().collection<PublicLink>('mexerica_drive_public_links')

let indexes: Promise<unknown> | undefined

async function ensureIndexes() {
  indexes ??= Promise.all([
    publicLinks().createIndex({ token: 1 }, { unique: true }),
    publicLinks().createIndex({ spaceId: 1, kind: 1, item: 1 }, { unique: true }),
    publicLinks().createIndex({ kind: 1, item: 1 }),
    publicLinks().createIndex({ teamId: 1, createdBy: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })
  await indexes
}

/** The item's link, made on the first call: an item has one address at a time. */
export async function insertLink(
  link: Pick<PublicLink, 'teamId' | 'spaceId' | 'kind' | 'item' | 'createdBy'>,
) {
  await ensureIndexes()
  const { spaceId, kind, item, ...rest } = link

  return (await publicLinks().findOneAndUpdate(
    { spaceId, kind, item },
    {
      $setOnInsert: {
        _id: randomUUID(),
        token: randomBytes(32).toString('base64url'),
        ...rest,
        createdAt: new Date(),
      },
    },
    { upsert: true, returnDocument: 'after' },
  )) as PublicLink
}

/** Turns off the links of files or documents that leave the Drive, for good. */
export async function dropItemLinks(kind: 'file' | 'document', items: string[]) {
  if (items.length) await publicLinks().deleteMany({ kind, item: { $in: items } })
}

/** The links of a folder and of those inside it. */
export async function dropFolderLinks(spaceId: string, under: RegExp) {
  await publicLinks().deleteMany({ spaceId, kind: 'folder', item: under })
}

/** A renamed folder keeps its address, and so do the ones inside it. */
export async function renameFolderLinks(
  spaceId: string,
  under: RegExp,
  next: (path: string) => string,
  session: ClientSession,
) {
  const rows = publicLinks().find({ spaceId, kind: 'folder', item: under }, { session })

  for (const { _id, item } of await rows.toArray()) {
    // Left by a folder of that name that no longer exists.
    await publicLinks().deleteOne({ spaceId, kind: 'folder', item: next(item) }, { session })
    await publicLinks().updateOne({ _id }, { $set: { item: next(item) } }, { session })
  }
}
