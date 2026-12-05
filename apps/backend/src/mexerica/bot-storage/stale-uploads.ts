import { logEvent } from '@/lib/observability'

import { providerFor } from './files'
import { discardUpload } from './quota'
import { storageFiles } from './store'
import { TICKET_TTL_MS } from './ticket'
import { UPLOAD_DEADLINE_MS } from './upload-deadline'

import type { BotStorageContext } from './files'

// An upload still sending past this has already failed at its deadline, so none publishes later.
const STALE_UPLOAD_MS = Math.max(TICKET_TTL_MS, 2 * UPLOAD_DEADLINE_MS)

/**
 * Drops uploads that never arrived. The record is claimed as 'discarding' first, so a late finish
 * loses the race, and it only goes, with its held room, once its bytes are gone: a failed remove is
 * retried next sweep.
 */
export async function dropStaleUploads(ctx: BotStorageContext, limit = 200): Promise<number> {
  const at = (ctx.now ?? (() => new Date()))()
  const before = new Date(at.getTime() - STALE_UPLOAD_MS)
  const stale = await storageFiles()
    .find({ state: { $in: ['pending', 'uploading', 'discarding'] }, updatedAt: { $lt: before } })
    .sort({ updatedAt: 1 })
    .limit(limit)
    .toArray()
  let dropped = 0

  for (const file of stale) {
    const claimed = await storageFiles().findOneAndUpdate(
      { _id: file._id, state: file.state, updatedAt: file.updatedAt },
      { $set: { state: 'discarding', updatedAt: at } },
      { returnDocument: 'after' },
    )

    if (!claimed) continue
    try {
      await (await providerFor(ctx, claimed.location)).remove(claimed.objectKey)
      if (await discardUpload(claimed, { state: 'discarding', updatedAt: at })) dropped++
    } catch {
      logEvent('warn', 'mexerica.bot_storage.stale_upload_kept', {})
    }
  }

  return dropped
}
