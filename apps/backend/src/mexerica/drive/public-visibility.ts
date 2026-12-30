import { storageSpaces } from '../bot-storage/store'

import { publicLinks } from './public-link-store'

import type { DocumentRow } from './storage'
import type { ClientSession } from 'mongodb'

function folderAncestors(folder: string) {
  const steps = folder.split('/')

  return ['', ...steps.map((_, index) => steps.slice(0, index + 1).join('/'))]
}

/** A public document or folder link opens the current head of every included document. */
export async function hasPublicLink(spaceId: string, rows: DocumentRow[], session?: ClientSession) {
  return Boolean(
    await publicLinks().findOne(
      {
        spaceId,
        $or: [
          { kind: 'document', item: { $in: rows.map((row) => row._id) } },
          {
            kind: 'folder',
            item: { $in: rows.flatMap((row) => folderAncestors(row.head.folder)) },
          },
        ],
      },
      { projection: { _id: 1 }, session },
    ),
  )
}

export async function hasPublicDraftLinks(teamId: string, userId: string, rows: DocumentRow[]) {
  const space = await storageSpaces().findOne({ teamId, kind: 'personal', ref: userId })

  return space ? hasPublicLink(space._id, rows) : false
}
