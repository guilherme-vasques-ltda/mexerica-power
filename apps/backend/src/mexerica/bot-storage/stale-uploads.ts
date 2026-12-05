import { logEvent } from '@/lib/observability'

import { providerFor } from './files'
import { LocalDiskProvider } from './providers/local'
import { discardUpload } from './quota'
import { storageFiles } from './store'
import { TICKET_TTL_MS } from './ticket'
import { UPLOAD_BEAT_MS, UPLOAD_MAX_MS, writerDeadline } from './upload-beat'

import type { BotStorageContext } from './files'

// A running upload refreshes its record every beat, so one this old has no writer left.
const STALE_UPLOAD_MS = Math.max(TICKET_TTL_MS, 12 * UPLOAD_BEAT_MS)

/**
 * Drops uploads that never arrived. The record is claimed as 'discarding' first, so a late finish
 * loses the race, and it only goes, with its held room, once its bytes are gone and no writer can
 * still publish them: a failed remove, or one before the writer's deadline, is tried next sweep.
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
      // A pending one has no writer, and any before it published nothing: its outcome is known,
      // and stays so when a removal must be retried.
      file.state === 'pending'
        ? { $set: { state: 'discarding', updatedAt: at, unstarted: true }, $unset: { sending: '' } }
        : { $set: { state: 'discarding', updatedAt: at } },
      { returnDocument: 'after' },
    )

    if (!claimed) continue
    try {
      // A writer that was running may still publish until its deadline: the record, and with it
      // the receipt, waits for one more removal past it. One that let its last bytes go may have
      // handed a server the whole body, which can still land: that record stays, removed each pass,
      // as does one whose writer predates the mark and so could not say. On the server's own disk,
      // the fenced removal past the deadline shuts out anything the writer had left to land.
      const provider = await providerFor(ctx, claimed.location)
      const local = provider instanceof LocalDiskProvider
      const writer = !claimed.unstarted
      const unknown = writer && ((claimed.sending && !local) || !claimed.guarded)
      const held = writer && (unknown || at.getTime() < writerDeadline(claimed))

      // Before the record goes, a disk write its writer had already scheduled is shut out too.
      if (!held && writer && local) await provider.removeFenced(claimed.objectKey)
      else await provider.remove(claimed.objectKey)
      if (held) {
        if (unknown) logEvent('warn', 'mexerica.bot_storage.upload_outcome_unknown', {})
        continue
      }
      if (await discardUpload(claimed, { state: 'discarding', updatedAt: at })) dropped++
    } catch {
      logEvent('warn', 'mexerica.bot_storage.stale_upload_kept', {})
    }
  }

  return dropped
}

/**
 * A write the server had already scheduled on its disk can land after the last removal, and its
 * writer can die before taking it back: once no writer can still own them, those bytes go too.
 */
export async function dropAbandonedPartials(ctx: BotStorageContext): Promise<number> {
  if (!(ctx.provider instanceof LocalDiskProvider)) return 0
  const at = (ctx.now ?? (() => new Date()))()

  return ctx.provider.dropAbandonedPartials(new Date(at.getTime() - UPLOAD_MAX_MS - UPLOAD_BEAT_MS))
}
