// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import type { Actor } from './access'
import type { DriveInput } from './contract'
import type { DocumentRow, Revision } from './storage'

const WINDOW_MS = 15 * 60_000
const MAX_AUTOMATIC = 20
const MAX_HISTORY = 1000

// Manual saves, publications and quoted versions are durable checkpoints.
// A sequence number still advances on every write, including coalesced drafts.
export function retainRevision(row: DocumentRow, next: Revision, automatic: boolean) {
  const prior = row.head
  const retired: string[] = []
  const at = Date.parse(next.createdAt)

  if (automatic) next.automaticSince = at
  if (
    automatic &&
    prior.automaticSince !== undefined &&
    prior.author === next.author &&
    at >= prior.automaticSince &&
    at - prior.automaticSince < WINDOW_MS &&
    row.published?.fileId !== prior.fileId &&
    !row.comments.some((c) => c.version === prior.version)
  ) {
    next.automaticSince = prior.automaticSince
    retired.push(prior.fileId)
  } else {
    row.history.push(prior)
  }
  const snapshots = row.history.filter((rev) => rev.automaticSince !== undefined)

  if (snapshots.length > MAX_AUTOMATIC) {
    const overflow = new Set(snapshots.slice(0, -MAX_AUTOMATIC).map((rev) => rev.fileId))

    row.history = row.history.filter((rev) => !overflow.has(rev.fileId))
    retired.push(...overflow)
  }
  // Never evict intentional work to meet the BSON limit.
  if (row.history.length > MAX_HISTORY)
    throw new AppError(
      422,
      'drive_history_limit',
      'Version history full. Duplicate the document to continue.',
    )
  row.head = next

  return retired
}

export function revision(
  actor: Actor,
  input: Pick<DriveInput, 'title' | 'folder' | 'template'>,
  version: number,
): Revision {
  return {
    version,
    title: input.title,
    folder: input.folder,
    template: input.template,
    fileId: '',
    author: actor.botId ?? actor.userId,
    createdAt: new Date().toISOString(),
  }
}
