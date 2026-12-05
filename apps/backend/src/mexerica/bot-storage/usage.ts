import { storageFiles } from './store'

import type { StorageSpace } from './types'

/** What a space holds, by fixed folder, with the trash apart. */
export async function spaceUsage(space: StorageSpace) {
  const rows = await storageFiles()
    .aggregate<{ _id: { root: string; trash: boolean }; bytes: number; files: number }>([
      { $match: { spaceId: space._id, state: 'ready' } },
      {
        $group: {
          _id: {
            root: { $arrayElemAt: [{ $split: ['$folder', '/'] }, 0] },
            trash: { $gt: ['$trashedAt', null] },
          },
          bytes: { $sum: '$size' },
          files: { $sum: 1 },
        },
      },
    ])
    .toArray()
  const folders: Record<string, { bytes: number; files: number }> = {}
  let trash = { bytes: 0, files: 0 }

  for (const row of rows) {
    if (row._id.trash) trash = { bytes: trash.bytes + row.bytes, files: trash.files + row.files }
    else folders[row._id.root] = { bytes: row.bytes, files: row.files }
  }
  const bytes = Object.values(folders).reduce((sum, f) => sum + f.bytes, trash.bytes)

  return { bytes, folders, trash }
}
