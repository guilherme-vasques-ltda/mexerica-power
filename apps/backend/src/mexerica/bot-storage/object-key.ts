import type { StorageSpaceKind } from './types'

const ID = /^[A-Za-z0-9_-]{1,128}$/

/**
 * The object key for a stored file: ids only, so no outside text ever becomes a path (no "../"),
 * and renaming or moving a file never copies bytes.
 */
export function storageObjectKey(
  teamId: string,
  kind: StorageSpaceKind,
  spaceId: string,
  fileId: string,
): string {
  for (const part of [teamId, spaceId, fileId]) {
    if (!ID.test(part)) throw new Error('invalid storage id')
  }

  return `mexerica/v1/${teamId}/${kind}/${spaceId}/${fileId}`
}
