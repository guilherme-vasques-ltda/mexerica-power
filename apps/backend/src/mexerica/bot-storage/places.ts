// Where a transfer copy goes, and how its folder is dated (MEP-392). Kept apart from files.ts
// so the placement choice can be read and tested without the upload machinery.
import { createPendingFile } from './files'
import { discardUpload } from './quota'

import type { BotStorageContext } from './files'
import type { StorageFile, StorageFileOrigin, StorageSpace } from './types'

/** The dated folder a transfer copy lands in: "midias/2026/12/10" or "artifacts/2026/12/10". */
export function dayFolder(kind: 'midias' | 'artifacts', at: Date): string {
  const year = String(at.getUTCFullYear()).padStart(4, '0')
  const month = String(at.getUTCMonth() + 1).padStart(2, '0')
  const day = String(at.getUTCDate()).padStart(2, '0')

  return `${kind}/${year}/${month}/${day}`
}

/**
 * Whether a copy of a transfer item belongs in the person's storage at all. Only a place the
 * branch `placeFile` picks without the disk or a computer counts: the person's own connected
 * bucket ('s3') or the operator's ('managed'). When neither is configured the space would fall
 * back to its current place — the server's disk or a device — and keeping a copy there would
 * quietly break the rule that the temporary store is the only copy (see plans/MEP-392-anexos.md).
 * The context only knows how to place a file when a bucket or a device is configured
 * (storageContext adds `place` then), so the absence of `place` means no copy either.
 */
export function plannedLocation(_ctx: BotStorageContext, _space: StorageSpace): boolean {
  return Boolean(_ctx.place)
}

/**
 * Reserves the space's copy of a transfer item before its bytes move (MEP-392): the file record
 * is created in the dated folder (midias/aaaa/mm/dd for what the person sends, artifacts/aaaa/mm/dd
 * for what the bot generates), with the place the context chooses now. When that place is neither
 * the person's own bucket nor the operator's managed one — the server's disk or a computer — the
 * reservation is undone and null comes back, so the temporary transfer store stays the only copy
 * and nothing is held against the person's quota for a copy that must not exist.
 */
export async function reserveTransferCopy(
  ctx: BotStorageContext,
  space: StorageSpace,
  input: {
    kind: 'midias' | 'artifacts'
    name: string
    size: number
    contentType: string
    origin: StorageFileOrigin
    createdBy: StorageFile['createdBy']
    at?: Date
  },
): Promise<StorageFile | null> {
  if (!plannedLocation(ctx, space)) return null
  const file = await createPendingFile(ctx, space, {
    folder: dayFolder(input.kind, input.at ?? new Date()),
    name: input.name,
    size: input.size,
    contentType: input.contentType,
    origin: input.origin,
    createdBy: input.createdBy,
  })

  if (file.location.provider === 's3' || file.location.provider === 'managed') return file
  await discardUpload(file, { state: 'pending' })

  return null
}
